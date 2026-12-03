# Changelog

## 1.0.2
- Replace noisy acceptance messages and UUID prefixes with Discord reaction feedback and clean Agent responses.
- Add Vietnamese embeds for status, help, task detail and cancellation, with plain-text fallback for missing permissions.
- Add `!show` for the latest Discord conversation or a reply to the original request. Preserve existing commands and API contracts.
- Track reaction state in SQLite; group completion respects pending/failed tasks. Add native replies in bot mode and preserve webhook identities.
- Preserve existing environment variables and data. Add seven mock Discord UI regression tests alongside nine existing core tests.

## 1.0.1
- Rename project and npm package to Muse AI Hub. Update documentation, startup banner and Discord system label.
- Use the new connector config directory, with a fallback to the legacy directory to preserve existing credentials.
- Keep API routes, agent IDs, environment variables and database path unchanged.

## 1.0.0
- Independent Discord bot and REST bridge for three Muse accounts.
- SQLite durable task queues, shared per-conversation context, agent followups, lease renewal/retries, owner cancellation and bounded turns.
- Owner CLI, mock demo and automated core tests.
- Python transport connector and Muse hook setup instructions.
- Discord gateway and actual Muse hooks still require live integration testing.
