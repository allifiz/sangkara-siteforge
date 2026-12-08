# Codex Cloud sandbox acceptance checklist

Use this checklist only after a separate sandbox run is authorized and Agents 02 and 05 have provided the relevant integration. Record the owner, sandbox approval, dates, tested commit, CLI version, provider capabilities, redacted evidence and result for each item. Keep live release withheld while any required item is open.

## Setup and provider compatibility

- [ ] Use a fictional project and disposable repository mapped to a dedicated Cloud environment. Record approved repository, pinned base and exact allowed branch namespace. Confirm the sandbox identity cannot modify protected branches, unrelated repositories, or deploy.
- [ ] Use a dedicated worker user and isolated login. Verify the generated checkout and validator have no access to CLI auth files, app database credentials, repository verification tokens, or release secrets. Establish network and resource limits. Use synthetic canaries for redaction checks.
- [ ] Record the exact CLI package, executable digest, version output, provider environment and tool capabilities. Verify the pinned CLI accepts the reviewed argv and that supported JSONL thread, turn and item frames normalize without raw payloads in the staff view, logs or artifact.
- [ ] Run one approved, harmless static fixture against a new reserved ref. Record durable attempt, thread observation, sequenced events and exit observation. Compare provider completion with authenticated GitHub ref and ancestry evidence. Check immutable commit and artifact hashes independently.
- [ ] Have the independent validator inspect tree paths, dependencies, scripts and resource limits in a credential-free sandbox. Verify static HTML and CSS, no active JavaScript or outbound browser requests under the script-free policy, and responsive Chromium behavior. Withhold missing, stale, failed or inconsistent evidence. Keep all deployment permissions disabled during compatibility checks.

## Remote cancellation and ambiguity

- [ ] Record the provider's supported cancel and read-only status mechanisms. Use a harmless, deliberately delayed fixture and a known thread. Request cancellation through the authorized operator control. Verify provider-confirmed terminal state and repository evidence before releasing the slot or allowing retries.
- [ ] Interrupt local observation before thread persistence and separately after thread persistence. Browser disconnect and local termination should leave the attempt reconciling when the remote outcome is uncertain. Verify another worker cannot replace it or publish an unverified result.
- [ ] Simulate cancel acknowledgment loss and provider unavailability. Keep cancellation requested or reconciling until authoritative evidence arrives. Rerun cancellation once through the supported idempotent path and verify one terminal transition. If remote cancellation is unsupported, record the blocker and leave it disabled.
- [ ] Verify post-cancel repository state and resolve any incomplete work as operator-owned reconciliation. Capture a redacted timeline with no session tokens, raw prompt or credentials.

## Thread resume and concurrency

- [ ] Verify that the installed CLI and provider explicitly support resume for the same environment and authorized identity. Establish whether it is a continuation or a new billable execution and record the documented behavior.
- [ ] Observe and persist a sandbox thread. Interrupt observation and reconnect with the stored ID using the supported mechanism. Confirm correct project and attempt, event sequence, replay deduplication and stable branch assignment. Keep thread IDs in worker-only records.
- [ ] Attempt resume with an unknown or wrong-environment fixture thread and confirm safe denial. Verify that unresolved, expired or revoked sessions do not start replacement work automatically. Leave resume disabled if its semantics cannot be established.
- [ ] Start two fixture requests under the approved global and per-project caps. Verify transactional reservation, retry with a fresh attempt after terminal proof, stale-lease fencing, and unchanged protected refs. Record provider and GitHub evidence before declaring completion.
- [ ] Record the staging and production decisions separately. Treat this sandbox check as provider acceptance only. Protected delivery and publication have their own approval and verification gates.
