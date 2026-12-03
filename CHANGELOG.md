# Changelog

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
