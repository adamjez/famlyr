# Feature: Filtered Person Search

> **Status:** Implemented
> **GitHub Issue:** #8
> **Author:** Copilot
> **Last Updated:** 2026-12-12

## Overview

Add a search mode to the family-tree persons list that filters the list by partial first or last name. Unlike the existing quick-select search, this search shows a browsable list of matches and does not open or select a person as a side effect of searching.

## User Stories

- As a family-tree editor, I want to search by part of a person's name and browse all matching people so that I can identify the person I mean without being taken directly to one search result.

## Requirements

### Functional

- [x] Extend the existing person-search input on the family-tree details page; do not add a separate filter input.
- [x] Search partial first-name and last-name text using the existing person-search matching behavior.
- [x] Pressing Enter without a selected result filters the person list without selecting a person or opening a detail panel.
- [x] Selecting a result still opens that person's details.
- [x] Display matching people in the existing person-card grid; selecting a card may open that person's details.
- [x] Debounce quick-search suggestions and require at least two non-whitespace characters before filtering.
- [x] Paginate matching results from the server. Clearing the filter restores the regular paginated person list.
- [x] Provide translated labels and accessible searching, no-results, and error states in English and Czech.
- [x] Preserve existing quick-select search behavior in the tree visualization, root-view navigator, and relationship workflows.

### Non-functional

- [x] Search must not load the entire tree into the browser; it must remain suitable for trees containing 10,000 people.
- [x] Searching must use the existing server-side name matching and stable result ordering.

## API Specification

### `GET /api/trees/{treeId}/persons/search`

**Description:** Search names in a family tree and return one page of matching people. Existing callers remain compatible; omitted pagination parameters retain the current behavior.

**Authentication:** Required, using the existing family-tree authorization.

**Query parameters:**

| Parameter | Rules |
|-----------|-------|
| `q` | Required; trimmed and at least 2 characters |
| `skip` | Optional; non-negative offset, defaults to `0` |
| `limit` | Optional; defaults to the current endpoint default and is clamped to the supported maximum |
| `excludePersonId` | Optional; preserves existing behavior |

**Response (200 OK):**
```json
{
  "persons": [
    {
      "id": "00000000-0000-7000-8000-000000000001",
      "firstName": "Jan",
      "lastName": "Novák",
      "gender": "Male",
      "birthDate": "1900-01-01",
      "deathDate": null
    }
  ],
  "hasMore": true
}
```

`hasMore` indicates whether additional matching people remain after this page. `persons` keeps the existing projection and ordering.

**Error Responses:**

| Status | Code | Description |
|--------|------|-------------|
| 400 | `QUERY_TOO_SHORT` | Search query is shorter than 2 characters |
| 400 | `INVALID_SKIP` | Search offset is negative |
| 404 | `TREE_NOT_FOUND` | Family tree does not exist |

## Data Model

No persisted data-model changes. Extend the existing search response with pagination metadata.

## Validation Rules

| Field | Rules |
|-------|-------|
| `q` | Trim whitespace; minimum length 2 |
| `skip` | Non-negative integer |
| `limit` | Clamp to the endpoint's supported maximum |

## Edge Cases

- An empty or whitespace-only query does not issue a request and shows the normal person list.
- A query shorter than two characters does not issue a request.
- No matching people shows a no-results state without opening a person.
- A failed search shows an error state and can be retried by changing the query.
- Clearing or changing the query prevents stale responses from replacing the current results.
- Editing or deleting a person while a filter is active does not cause the search field to select a different person.

## Security Considerations

- Use the existing tree authorization and search endpoint; do not expose people outside the requested tree.
- Keep query handling parameterized through the existing EF Core search path.

## Out of Scope

- Changing search matching, ranking, or fuzzy-search behavior.
- Replacing quick-select search in the tree visualization, root-view navigator, or relationship dialogs.
- Searching notes, dates, relationships, or other person fields.
- Persisting searches or adding advanced filters.

## Related

- Depends on: Existing person search endpoint and paginated tree-person list
