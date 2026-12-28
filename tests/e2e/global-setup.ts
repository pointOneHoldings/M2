import { resetDatabase } from "../test-database";
import { e2eDatabaseUrl } from "../test-env";

export default function setup() {
  return resetDatabase(e2eDatabaseUrl);
}
