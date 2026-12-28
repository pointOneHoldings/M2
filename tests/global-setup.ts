import { resetDatabase } from "./test-database";
import { testDatabaseUrl } from "./test-env";

export default function setup() {
  return resetDatabase(testDatabaseUrl);
}
