# Feature: Merge Duplicate Persons

> **Status:** Implemented

## Overview

Allow a user to merge two duplicate people in the same family tree, selecting which record survives and choosing which values to keep when their details differ.

## User Story

As a family tree owner, I want to merge duplicate records for the same person so their details, photos, and family relationships appear on one person.

## Requirements

### Functional

- [x] Start a merge from a person's details and search for the duplicate in the same tree.
- [x] Search all name terms in either order and browse up to 50 matching people in the expanded search dialog.
- [x] Distinguish same-name records with stable short IDs, photos, vital dates, gender, and relationship context.
- [x] Expand each person's notes on demand while comparing merge candidates.
- [x] Choose which person ID survives and choose the source for each conflicting field.
- [x] Merge notes by keeping either value or combining both without repeating identical text.
- [x] Transfer photos, preserving a single primary photo and order; reject merges that exceed the existing 20-photo limit.
- [x] Transfer relationships, remove self-relationships and duplicates, and reject a result with more than two parents.
- [x] Update saved root views that point at the removed person to point at the surviving person.
- [x] Delete the duplicate only after all changes can be committed atomically.
- [x] Reject missing, identical, or cross-tree person IDs without changing either person.
- [x] Confirm the irreversible operation before submitting it.
- [x] Provide English and Czech strings for all new user-visible text.

### Non-functional

- Scope all lookups and writes to the requested family tree.
- Preserve the surviving person's ID.
- Leave both records unchanged if validation or persistence fails.

## API

`POST /api/trees/{treeId}/persons/{keepPersonId}/merge`

The request identifies the duplicate person and field-value sources. A successful response returns the surviving person's detail.

## Out of Scope

- Automatic duplicate detection.
- Undoing a completed merge.
