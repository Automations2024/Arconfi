const test = require("node:test");
const assert = require("node:assert");
const { summarizeDiagnosticReports } = require("../src/setupTaskImportService");

const REV = "Environment: esec Revision: 11.13.26.10.0 The configuration package X was generated using setup data from environment etpk-dev1 with 11.13.26.07.0 revision.";

test("account rule row errors show the real Oracle cause, not only the revision note", () => {
  const log = `${REV} Status Details: A total of 0 rows were processed. 10 rows of them failed. \\t\\tRow Identifier: TID_FA_PROCEEDS_RS,C. Status: Error. Message Code: . Message Text: \\t\\tThe data row that caused the exception exists in the XLA_ADR_RULE.csv file. \\t\\tThe data row can be found in batch file AccountRule\\/1_BATCH.zip. \\t\\tSetup import can't be completed because either the subledger Not Applicable, ledger Not Applicable, or chart of accounts TID Accounting KFF isn't found. \\t\\tRow Identifier: TID_X,C.`;
  const report = "AccountRule Completed with errors A total of 0 rows were processed. 98 rows of them failed and 0 rows completed with warnings.";
  const message = summarizeDiagnosticReports([{ text: log }, { text: report }]);
  assert.match(message, /^98 row\(s\) failed\. Setup import can't be completed .*TID Accounting KFF isn't found\./);
  assert.match(message, /Oracle revision mismatch: source 11\.13\.26\.07\.0, destination 11\.13\.26\.10\.0\.$/);
});

test("flexfield column conflict (FND-2945) is surfaced", () => {
  const log = `${REV} JBO-27024: Failed ... FND_DF_SEG_COL_NAME_UNIQUE: FND-2945 The column name USER_DEF_ATTRIBUTE1 already exists within the segments. Enter a unique column name. In application 10036, descriptive flexfield PROJECTS_STD_COST_COLLECTION, context PJC_All, and segment Cost Clearing Account_Conv, the column name must be unique. [01]: oracle.jbo.RowValException`;
  assert.match(summarizeDiagnosticReports([{ text: log }]), /^FND-2945 The column name USER_DEF_ATTRIBUTE1 already exists.*must be unique\. Oracle revision mismatch/);
});

test("missing value set (JBO-25072 ValueSetCodeLOV) is surfaced", () => {
  const log = `${REV} oracle.jbo.ListBindingMismatchException: JBO-25072: Applying List binding ValueSetCodeLOV with given set of values leads to no matching row for a row of type :Segment, key oracle.jbo.Key[201 PO_HEADERS Equipment Repair Service Shipping Code ] at oracle.apps`;
  assert.match(summarizeDiagnosticReports([{ text: log }]), /value set used by flexfield segment \[201 PO_HEADERS Equipment Repair Service Shipping Code\] does not exist in the destination/);
});

test("existing known-cause messages are unchanged", () => {
  assert.strictEqual(
    summarizeDiagnosticReports([{ text: "A primary ledger is required for this business unit." }]),
    "A primary ledger is required for this business unit.",
  );
});
