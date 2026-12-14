# Development workflow

- Read the current request and relevant plan or runbook. Continue from the last accepted phase and respect its review boundary.
- Check Git status and the relevant diffs before editing. Preserve existing work, keep changes in scope, and reuse application code and accepted verification evidence.
- Every data import feature must ship a complete administrator-facing workflow in Data Import. Provide source selection, validation and preview, explicit commit confirmation, results, and receipt lookup and recovery. Support EN/RU and enforce live permissions and privacy safeguards throughout. Administrators must be able to complete the workflow through the UI without scripts or manual token handling.
- Run the smallest set of checks that covers changed behavior or missing acceptance criteria. Use disposable local databases for integration work. Regenerate and check OpenAPI when an API contract changes.
- Keep private source JSON, approvals, database dumps, credentials and tokens out of Git, logs and public artifacts. Preserve approved bytes and check their digests when preparing an import. Use synthetic test data.
- Review the staged diff before committing. When asked to commit, report the hash, branch and exact push command. Push, deploy, migrate or access a hosted database only when authorized for the specific target.
