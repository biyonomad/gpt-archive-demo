# GPT Archive

GPT Archive builds a local index of exported conversations. This edition recovers the original dashboard, token search and search worker, conversation-tree processing, activity analytics, category overlays, and archive discovery. The included conversations are fictional.

## Run the demo

With Python 3.10 or newer, run `python3 demo.py` followed by `python3 assets/serve.py`. Open the loopback URL printed by the server. Use the Explorer to search for **weather** and the First Mention view to inspect the earliest synthetic example. Use Ctrl+C to close this demo server. Tests run with `python3 -m unittest discover -s tests -v`.

## Data boundaries

The demo uses the fixtures in this repository. Generated product data is ignored by Git. The server only binds to loopback and serves an allowlist of UI resources and synthetic indexes. Original archives, account links, source paths, macOS launchers, and production ZIP update and rollback orchestration are outside this edition. The retained processors support the local index workflow; the public demo has only been exercised on fictional data.

## License

The owner’s licensing decision is pending.
