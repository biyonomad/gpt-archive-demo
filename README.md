# Conversation Archive Demo

An offline browser demonstration of searching and reading a conversation archive.

## Problem

A useful personal archive needs a way to locate a conversation without relying on an outside service.

## Features

Search titles and message text, browsable result cards, keyboard-friendly controls and a result count.

## Technology

HTML, CSS and JavaScript. Node.js provides the optional test runner.

## Architecture

`archive.js` exposes a pure fixture search for tests and renders the same search in the browser. DOM nodes are filled with text.

## Installation

Open `index.html` in a modern desktop browser.

## Demo

Search for `weather` or `checklist` and open the matching conversation.

## Integrations and privacy

The conversations were written for the demo. The page uses local files, keeps the query in memory and has zero external dependencies. This edition requires no account or service configuration.

## Status and scope

Demo edition. This newly implemented sample demonstrates search and reading. Original export ingestion, indexing, launchers, migration, local service and private conversations are outside this edition.

## Tests

Run `node --test test.cjs` with Node.js 20 or newer.

## License

The owner’s licensing decision is pending.
