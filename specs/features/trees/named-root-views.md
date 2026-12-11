# Feature: Named Root Views

> **Status:** Implemented
> **GitHub Issue:** #TBD
> **Author:** Adam Jež
> **Last Updated:** 2026-12-11

## Overview

Allow users to create named navigation views from a person in a family tree. Opening a view
shows that person as the root and their descendants through all generations, instead of selecting
an inferred surname or root family and landing on a small, folded portion of the tree.

## User Stories

- As a user, I want to choose a person and name a root view so that I can navigate to a meaningful
  lineage instead of relying on surnames.
- As a user, I want my named root views saved with the tree so that they remain available on other
  devices.
- As a user, I want to rename or delete a root view so that I can keep the list useful.

## Requirements

### Functional

- [x] Create a root view with a name and a person from the current tree.
- [x] List saved root views in the tree viewer.
- [x] Open a root view with its selected person at the top and all descendants through every
  generation visible; do not include that person's ancestors.
- [x] Include spouse connections for the root and descendants.
- [x] Rename and delete saved root views.
- [x] Persist root views on the server, scoped to their family tree.
- [x] Remove a root view when its selected person or family tree is deleted.
- [x] Replace the surname and inferred root-family grouping controls with the named root view
  workflow.

### Non-functional

- [x] Reuse the already loaded tree data; root navigation makes no additional person-data requests.
- [x] Preserve the existing tree zoom, folding, search, and whole-tree behavior.
- [x] Support trees with up to 10,000 persons.

## API Specification

### `GET /api/trees/{treeId}/root-views`

Returns the named root views belonging to the tree.

### `POST /api/trees/{treeId}/root-views`

Creates a named root view from a person in the specified tree.

**Request:**
```json
{
  "rootPersonId": "00000000-0000-0000-0000-000000000001",
  "name": "Grandmother's family"
}
```

### `PUT /api/trees/{treeId}/root-views/{rootViewId}`

Updates the name of a saved root view.

### `DELETE /api/trees/{treeId}/root-views/{rootViewId}`

Deletes a saved root view.

## Data Model

Each root view has a UUIDv7 identifier, family-tree ID, root-person ID, name, and creation time.
The family tree and person relationships cascade on deletion.

## Validation Rules

| Field | Rules |
|-------|-------|
| Name | Required, trimmed, maximum 100 characters |
| Person ID | Required and must reference a person in the specified family tree |

## Edge Cases

- A person with no descendants still produces a valid one-person root view.
- A missing or deleted root view returns not found.
- A view cannot be created for a person from another tree.
- A tree with no persons can still list an empty set of root views.

## Security Considerations

- Validate that the selected person belongs to the tree in the route.
- Follow the existing API's authorization model.

## Out of Scope

- Sharing or ordering views between different family trees.
- Automatically generating named views from surnames.

## Open Questions

- None.

## Related

- Related: `large-tree-navigation.md`
- Related: `view-tree.md`
