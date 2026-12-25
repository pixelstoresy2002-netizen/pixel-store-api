# LAP-102 integration handoff checkpoint

The deployed API release is `edc2b33f3c6a5fc1aba0eabfcf91429aacb9a005`. Its 33-operation OpenAPI/Postman contract remains unchanged by the local provisioning scripts. The owner reports that Customer integration passed 54 isolated tests, four live read-only browser scenarios, nine local inquiry/missing-rate scenarios and 33-operation OpenAPI/Postman parity. These are reported results, not rerun by this checkpoint.

The owner reports successful interactive Admin login and protected read using the isolated session runner. This does not establish that Admin product mutations, uploads or origin-protected writes were accepted. No personal browser profile or session material was transferred.

The approved demonstration manifest has not been applied. Its product/variant IDs, price windows and image names in a dry-run are **planned**, not deployed facts. Do not distribute them as working slugs, filter queries, images or offer examples until the approved provisioning is complete and public reads confirm them. No controlled production inquiry has been submitted by the direct provisioning workflow.

After separately authorized provisioning, verify public variant detail, stable IDs, attribute filters, active offer windows, homepage content and image delivery against the deployed API. Report only observed results to Customer. Perform protected Admin write/upload acceptance separately through the genuine permitted origin and session, without exporting credentials. A controlled inquiry requires its existing separate operational authorization and must use the agreed synthetic data. See `DIRECT_PROVISIONING_BOUNDARY.md` for method, prerequisites and failure handling.

Security remains open: the reviewed Effect/mysql2 override candidate is not applied and is not established as supported by Prisma's exact pins. Four high entries remain in the deployed dependency tree. Phone-keyed throttling does not prevent rotating-number abuse. See `DEPENDENCY_SECURITY.md` before considering the release complete.
