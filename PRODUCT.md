# Replix

**Add offline. Keep everything else.** Working positioning for a developer SDK.

## Who benefits

Developers maintaining an existing billing, warehouse, inventory, logistics or field-service app want selected workflows to survive an outage. Their users need to know what is saved on this device, what the server has accepted and what needs attention. Solicio, a business management SaaS, is the first intended integration. Its database, APIs and permissions must be inspected before integration.

## A demonstration worth building

A shop loses connectivity. One employee creates a customer and invoice draft. Another edits the customer's existing contact details in a separate scenario. Close and reopen the local database, reconnect, and deliberately lose an upload acknowledgement. Demonstrate that an accepted operation has one business effect and that conflicting edits remain visible. Reject a draft and show its reason, preserve dependent work and allow an unrelated customer edit to proceed.

During Phase 1 demonstrate only local persistence and rollback. In later phases make “saved locally”, “accepted remotely” and “needs review” distinct states.

## Why a team might choose it

Treat these as hypotheses to test against alternatives such as PowerSync, RxDB, Firestore and PouchDB. Existing products already provide offline functionality.

- Retrofit one workflow while keeping existing authentication, backend validation and database. Measure time to first working integration and application changes required.
- Provide reusable policies for field edits, append-only records and stock movements. Demonstrate a policy with two disconnected clients.
- Isolate rejected groups, block only dependent work and provide a recovery path. Test a bad operation in the middle of a queue.
- Give developers an inspector and repeatable failure scenarios. Measure whether a developer can diagnose and recover a failed draft without editing storage manually.
- Support self-hosted deployments. Avoid requiring a proprietary cloud service for basic replication.

## Business boundaries

Start Solicio with customers, cached products and provisional invoice drafts. Keep final invoice numbering, external registrations, payment settlement and other authoritative decisions server-controlled pending specific requirements. A provisional cash entry is distinct from confirmed payment. Replaying a database transaction cannot undo an external payment.

Ten units minus movements of three and four leaves three. Two sales of eight from the same opening stock still oversell by six. Disconnected devices need quotas, online checks or explicit reconciliation for limited resources. Communicate these limits clearly.
