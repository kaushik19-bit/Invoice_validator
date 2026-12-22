import assert from "node:assert/strict";

// Types
type Invoice = {
  vendor: unknown;
  due_date: unknown;
  line_items: {
    qty: number;
    unit_price: number;
  }[];
  total: number;
};

type BatchResult = {
  custom_id: string;
  result:
    | { type: "succeeded"; data: Invoice }
    | { type: "errored"; error_type: string }
    | { type: "expired" }
    | { type: "canceled" };
};

// 1. Validate invoice data
function validate(data: Invoice): string[] {
  const errors: string[] = [];

  if (typeof data.vendor !== "string" || !data.vendor.trim()) {
    errors.push("Vendor must be a non-empty string");
  }

  if (
    data.due_date !== null &&
    (typeof data.due_date !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(data.due_date) ||
      new Date(data.due_date).toISOString().slice(0, 10) !== data.due_date)
  ) {
    errors.push("Invalid due_date");
  }

  let calculatedTotal = 0;

  if (!Array.isArray(data.line_items)) {
    errors.push("Line items must be an array");
  } else {
    data.line_items.forEach((item, index) => {
      if (typeof item.qty !== "number" || item.qty <= 0) {
        errors.push(`Line ${index + 1}: qty must be greater than 0`);
      }

      if (
        typeof item.unit_price !== "number" ||
        item.unit_price < 0
      ) {
        errors.push(`Line ${index + 1}: unit_price must be >= 0`);
      }

      if (
        typeof item.qty === "number" &&
        typeof item.unit_price === "number" &&
        item.qty > 0 &&
        item.unit_price >= 0
      ) {
        calculatedTotal += item.qty * item.unit_price;
      }
    });
  }

  if (
    typeof data.total !== "number" ||
    !Number.isFinite(data.total) ||
    Math.abs(calculatedTotal - data.total) > 0.01
  ) {
    errors.push("Invoice total does not match line items");
  }

  return errors;
}

// 2. Reconcile batch results
function reconcile(
  requested_ids: string[],
  results: BatchResult[]
) {
  const ok: string[] = [];
  const retry: string[] = [];
  const human_review: string[] = [];

  const resultMap = new Map(
    results.map(item => [item.custom_id, item.result])
  );

  for (const id of requested_ids) {
    const result = resultMap.get(id);

    if (!result) {
      continue;
    }

    if (result.type === "succeeded") {
      const errors = validate(result.data);

      if (errors.length === 0) {
        ok.push(id);
      } else {
        human_review.push(id);
      }
    } else if (result.type === "expired") {
      retry.push(id);
    } else if (
      result.type === "errored" &&
      ["overloaded_error", "api_error"].includes(result.error_type)
    ) {
      retry.push(id);
    } else {
      // Other errors and canceled results need human review.
      human_review.push(id);
    }
  }

  const missing = requested_ids.filter(
    id => !resultMap.has(id)
  );

  return { ok, retry, human_review, missing };
}

// 3. Build new batch requests
function build_resubmit<T extends { custom_id: string }>(
  retry_ids: string[],
  original_requests: T[]
): T[] {
  const requestMap = new Map(
    original_requests.map(request => [
      request.custom_id,
      request
    ])
  );

  return retry_ids
    .map(id => requestMap.get(id))
    .filter((request): request is T => request !== undefined);
}

// ---------------- SAMPLE DATA ----------------

const requested_ids = [
  "inv-262",
  "inv-293",
  "inv-823",
  "inv-506",
  "inv-742",
  "inv-799",
  "inv-810"
];

const results: BatchResult[] = [
  {
    custom_id: "inv-293",
    result: {
      type: "succeeded",
      data: {
        vendor: "Sunrise Textiles",
        due_date: null,
        line_items: [
          { qty: 3, unit_price: 250 },
          { qty: 7, unit_price: 1450 }
        ],
        total: 10850
      }
    }
  },
  {
    custom_id: "inv-742",
    result: {
      type: "errored",
      error_type: "invalid_request_error"
    }
  },
  {
    custom_id: "inv-799",
    result: {
      type: "errored",
      error_type: "overloaded_error"
    }
  },
  {
    custom_id: "inv-262",
    result: {
      type: "succeeded",
      data: {
        vendor: "Kaveri Foods",
        due_date: "2027-01-15",
        line_items: [
          { qty: 5, unit_price: 250 },
          { qty: 2, unit_price: 120 }
        ],
        total: 1490
      }
    }
  },
  {
    custom_id: "inv-506",
    result: { type: "expired" }
  },
  {
    custom_id: "inv-823",
    result: {
      type: "succeeded",
      data: {
        vendor: "Zenith Plastics",
        due_date: null,
        line_items: [
          { qty: 4, unit_price: 250 },
          { qty: 5, unit_price: 499 }
        ],
        total: 3495
      }
    }
  }
];

// Run reconciliation
const output = reconcile(requested_ids, results);

console.log("Reconciliation Output:");
console.log(JSON.stringify(output, null, 2));

// Build retry requests
const original_requests = requested_ids.map(custom_id => ({
  custom_id,
  params: {
    model: "claude-sonnet",
    max_tokens: 1024
  }
}));

const resubmit = build_resubmit(
  output.retry,
  original_requests
);

console.log("\nResubmit Requests:");
console.log(JSON.stringify(resubmit, null, 2));

// ---------------- TESTS ----------------

console.log("\nRunning Tests...");

// Test 1: Valid invoice
const validInvoice: Invoice = {
  vendor: "Test Vendor",
  due_date: null,
  line_items: [{ qty: 2, unit_price: 100 }],
  total: 200
};

assert.deepEqual(validate(validInvoice), []);
console.log("PASS: Valid invoice");

// Test 2: Invalid invoice total
const invalidInvoice = {
  ...validInvoice,
  total: 150
};

assert.ok(validate(invalidInvoice).length > 0);
console.log("PASS: Invalid invoice total detected");

// Test 3: Reconciliation results
assert.deepEqual(output.ok, ["inv-262", "inv-823"]);
assert.deepEqual(output.retry, ["inv-506", "inv-799"]);
assert.deepEqual(output.human_review, ["inv-293", "inv-742"]);
assert.deepEqual(output.missing, ["inv-810"]);

console.log("PASS: Reconciliation");

// Test 4: Resubmit keeps original custom_ids
assert.deepEqual(
  resubmit.map(item => item.custom_id),
  ["inv-506", "inv-799"]
);

console.log("PASS: Resubmit requests");

// Test 5: Results arrive in different order
const reversed = reconcile(
  requested_ids,
  [...results].reverse()
);

assert.deepEqual(reversed, output);
console.log("PASS: Order-independent matching");

console.log("\nAll tests passed!");