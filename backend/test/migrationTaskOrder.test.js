const test = require("node:test");
const assert = require("node:assert");
const { buildOperations, buildTaskOrder } = require("../src/migrationService");

const created = (code, name, key) => ({
  configurationItem: code,
  configurationName: name,
  dataset: "D",
  recordKey: key,
  status: "ADDED_SOURCE",
  source: { fields: { Code: key }, metadata: {} },
  target: null,
  changes: [],
});

test("operations follow the Oracle setup task list order, not alphabetical order", async () => {
  // Order shown on screen (Oracle task list) for Procurement Foundation.
  const tasks = [
    { code: "PO_MANAGE_PROCUREMENT_AGENTS", name: "Manage Procurement Agents" },
    { code: "ORA_RCS_MANAGE_SHIPPING_LOOKUPS", name: "Manage Carriers Lookups" },
    { code: "WSH_MANAGE_CARRIERS", name: "Manage Carriers" },
    { code: "PO_CONFIGURE_PROCUREMENT_BUSINESS_FUNCTION", name: "Configure Procurement Business Function" },
  ];
  const comparison = {
    results: [
      created("WSH_MANAGE_CARRIERS", "Manage Carriers", "UPS"),
      created("PO_CONFIGURE_PROCUREMENT_BUSINESS_FUNCTION", "Configure Procurement Business Function", "TID"),
      created("ORA_RCS_MANAGE_SHIPPING_LOOKUPS", "Manage Carriers Lookups", "COMMONCARRIER"),
      created("PO_MANAGE_PROCUREMENT_AGENTS", "Manage Procurement Agents", "TID"),
    ],
  };
  const { operations } = await buildOperations(comparison, new Map(), buildTaskOrder(tasks));
  const order = [...new Set(operations.map((op) => op.configurationName))];
  assert.deepStrictEqual(order, [
    "Manage Procurement Agents",
    "Manage Carriers Lookups",
    "Manage Carriers",
    "Configure Procurement Business Function",
  ]);
});

test("without a task order the previous alphabetical order is kept", async () => {
  const comparison = {
    results: [
      created("WSH_MANAGE_CARRIERS", "Manage Carriers", "UPS"),
      created("ORA_RCS_MANAGE_SHIPPING_LOOKUPS", "Manage Carriers Lookups", "COMMONCARRIER"),
    ],
  };
  const { operations } = await buildOperations(comparison);
  assert.deepStrictEqual(operations.map((op) => op.configurationName), ["Manage Carriers", "Manage Carriers Lookups"]);
});
