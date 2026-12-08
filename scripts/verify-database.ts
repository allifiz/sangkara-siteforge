import { readFile } from "node:fs/promises";
import { disposableDatabase } from "../src/modules/mvp/database";

async function verify() {
  const db = await disposableDatabase();
  try {
    for (const test of [
      "src/modules/integrations/queue-regression.sql",
      "src/modules/portal/verification/portal.sql",
    ]) {
      await db.exec(await readFile(test, "utf8"));
      console.log(`Passed ${test}`);
    }
  } finally {
    await db.close();
  }
}
void verify();
