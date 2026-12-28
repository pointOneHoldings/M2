"""The request half of contracts/cad-reader, version 1."""

from typing import Annotated, Literal

from pydantic import BaseModel, Field, HttpUrl

CONTRACT_VERSION = 1


class UploadTarget(BaseModel):
    url: HttpUrl
    headers: dict[str, str]


class SourceFile(BaseModel):
    url: HttpUrl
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
