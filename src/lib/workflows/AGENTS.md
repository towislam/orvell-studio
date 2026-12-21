# Workflows

- Stored download links are erased by the daily download-link-cleanup workflow only through erase_expired_download_links (selection, erasure and audit note in one database step, with its own keep-period floor); the keep period lives in src/lib/download-link-cleanup.ts. Never add a database cron job: recurring work is an App Workflow.
