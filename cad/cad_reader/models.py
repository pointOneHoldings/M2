"""The request half of contracts/cad-reader, version 1."""

from typing import Annotated, Literal
from urllib.parse import urlsplit

from pydantic import AfterValidator, BaseModel, Field

CONTRACT_VERSION = 1


def _web_address(url: str) -> str:
    # Kept as sent: parsing and rebuilding a signed URL can break its signature.
    parts = urlsplit(url)
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise ValueError("must be an http or https URL")
    return url


WebAddress = Annotated[str, AfterValidator(_web_address)]


class UploadTarget(BaseModel):
    url: WebAddress
    headers: dict[str, str]


class SourceFile(BaseModel):
    url: WebAddress
    name: Annotated[str, Field(min_length=1)]
    format: Literal["dxf", "step"]
    sizeBytes: Annotated[int, Field(gt=0)]


class PreviewTargets(BaseModel):
    glb: UploadTarget
    svg: UploadTarget


class AnalyzeRequest(BaseModel):
    contractVersion: Literal[1]
    requestId: Annotated[str, Field(min_length=1)]
    file: SourceFile
    unitsOverride: Literal["in", "mm"] | None
    previews: PreviewTargets
