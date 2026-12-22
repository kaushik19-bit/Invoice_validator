# Invoice Validator

Small TypeScript script that reconciles batch invoice-processing results.

## What it does

- Validates extracted invoice data (vendor, due date, line items, total).
- Reconciles batch results into `ok`, `retry`, `human_review`, and `missing`.
- Builds resubmit requests for retryable IDs while keeping original request payloads.
- Runs the included sample data and a few assert-based checks.

## Setup

```bash
npm install
```

## Run

```bash
npm start
```

This executes `batch_reconciliation.ts` with `tsx`, prints the reconciliation output, prints resubmit requests, and runs the built-in tests.
