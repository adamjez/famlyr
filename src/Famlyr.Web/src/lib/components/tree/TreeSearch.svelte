<script lang="ts">
	import type { PersonModel } from '$lib/types/api';
	import { searchPersons as searchPersonsApi } from '$lib/api/persons';
	import { t } from '$lib/i18n.svelte';
	import { searchPersons, type SearchResult } from '$lib/services/tree/treeSearch';

	interface Props {
		persons: PersonModel[];
		onSelect: (person: PersonModel) => void;
		treeId?: string;
		placeholder?: string;
		inline?: boolean;
		onFilter?: (query: string) => void;
		onClearFilter?: () => void;
	}

	let {
		persons,
		onSelect,
		treeId,
		placeholder,
		inline = false,
		onFilter,
		onClearFilter
	}: Props = $props();

	let query = $state('');
	let results = $state<SearchResult[]>([]);
	let showDropdown = $state(false);
	let highlightedIndex = $state(-1);
	let keyboardSelection = $state(false);
	let isSearching = $state(false);
	let searchError = $state(false);
	let inputElement: HTMLInputElement;
	let debounceTimer: ReturnType<typeof setTimeout> | null = null;
	let searchRequestId = 0;
	const minSearchLength = $derived(treeId ? 2 : 1);
	const searchPlaceholder = $derived(placeholder ?? `${t('searchPersons')} (/)`);

	function handleInput() {
		showDropdown = true;
		highlightedIndex = -1;
		keyboardSelection = false;
		searchError = false;
		const requestId = ++searchRequestId;
		const searchQuery = query.trim();

		if (debounceTimer) clearTimeout(debounceTimer);

		if (searchQuery.length === 0) {
			onClearFilter?.();
		}

		if (searchQuery.length < minSearchLength) {
			results = [];
			isSearching = false;
			return;
		}

		isSearching = true;
		debounceTimer = setTimeout(() => void performSearch(searchQuery, requestId), 100);
	}

	async function performSearch(searchQuery: string, requestId: number) {
		if (!treeId) {
			results = searchPersons(persons, searchQuery, 10);
			isSearching = false;
			return;
		}

		try {
			const response = await searchPersonsApi(treeId, searchQuery, { limit: 10 });
			if (requestId === searchRequestId) {
				results = response.persons.map((person) => ({
					person: { ...person, primaryPhotoUrl: null },
					score: 1
				}));
			}
		} catch {
			if (requestId === searchRequestId) {
				results = [];
				searchError = true;
			}
		} finally {
			if (requestId === searchRequestId) {
				isSearching = false;
			}
		}
	}

	function handleSelect(result: SearchResult) {
		searchRequestId++;
		isSearching = false;
		query = '';
		results = [];
		showDropdown = false;
		highlightedIndex = -1;
		keyboardSelection = false;
		onClearFilter?.();
		onSelect(result.person);
	}

	function handleKeydown(event: KeyboardEvent) {
		if (event.key === 'Enter' && onFilter && query.trim().length >= minSearchLength) {
			event.preventDefault();
			if (keyboardSelection && highlightedIndex >= 0 && highlightedIndex < results.length) {
				handleSelect(results[highlightedIndex]);
			} else {
				if (debounceTimer) {
					clearTimeout(debounceTimer);
					debounceTimer = null;
				}
				searchRequestId++;
				isSearching = false;
				showDropdown = false;
				highlightedIndex = -1;
				keyboardSelection = false;
				onFilter(query.trim());
			}
			return;
		}

		if (!showDropdown || results.length === 0) {
			if (event.key === 'Escape') {
				showDropdown = false;
				inputElement?.blur();
			}
			return;
		}

		switch (event.key) {
			case 'ArrowDown':
				event.preventDefault();
				highlightedIndex = Math.min(highlightedIndex + 1, results.length - 1);
				keyboardSelection = true;
				break;
			case 'ArrowUp':
				event.preventDefault();
				highlightedIndex = Math.max(highlightedIndex - 1, -1);
				keyboardSelection = true;
				break;
			case 'Enter':
				event.preventDefault();
				if (highlightedIndex >= 0 && highlightedIndex < results.length) {
					handleSelect(results[highlightedIndex]);
				}
				break;
			case 'Escape':
				showDropdown = false;
				highlightedIndex = -1;
				inputElement?.blur();
				break;
		}
	}

	function handleBlur() {
		setTimeout(() => {
			showDropdown = false;
			highlightedIndex = -1;
			keyboardSelection = false;
		}, 150);
	}

	function handleFocus() {
		if (query.trim().length >= 1 && results.length > 0) {
			showDropdown = true;
		}
	}

	export function focus() {
		inputElement?.focus();
	}

	function formatName(person: PersonModel): string {
		const first = person.firstName ?? t('unknown');
		const last = person.lastName ?? '';
		return `${first} ${last}`.trim();
	}

	function formatYears(person: PersonModel): string {
		const birth = person.birthDate ? new Date(person.birthDate).getFullYear() : '?';
		const death = person.deathDate ? new Date(person.deathDate).getFullYear() : null;
		if (death) {
			return `(${birth}-${death})`;
		}
		return `(${birth}-)`;
	}
</script>

<div class="tree-search" class:tree-search-inline={inline}>
	<div class="search-input-wrapper">
		<svg
			class="search-icon"
			width="16"
			height="16"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			stroke-width="2"
		>
			<circle cx="11" cy="11" r="8" />
			<line x1="21" y1="21" x2="16.65" y2="16.65" />
		</svg>
		<input
			bind:this={inputElement}
			type="text"
			bind:value={query}
			oninput={handleInput}
			onkeydown={handleKeydown}
			onblur={handleBlur}
			onfocus={handleFocus}
			placeholder={searchPlaceholder}
			class="search-input"
			aria-label={t('searchPersons')}
			aria-expanded={showDropdown && results.length > 0}
			aria-controls="search-results"
			role="combobox"
			autocomplete="off"
		/>
		<kbd class="shortcut-hint">/</kbd>
	</div>

	{#if onFilter}
		<p class="search-hint">{t('pressEnterToFilter')}</p>
	{/if}

	{#if showDropdown && (results.length > 0 || query.trim().length >= 1)}
		<ul id="search-results" class="search-dropdown" role="listbox">
			{#if searchError}
				<li class="search-status">{t('searchFailed')}</li>
			{:else if query.trim().length < minSearchLength}
				<li class="search-status">{t('searchMinLength')}</li>
			{:else if isSearching}
				<li class="search-status">{t('searching')}</li>
			{:else if results.length === 0 && query.trim().length >= minSearchLength}
				<li class="search-status">{t('noPersonsFound')}</li>
			{:else}
				{#each results as result, index}
					<li role="option" aria-selected={highlightedIndex === index}>
						<button
							type="button"
							class="search-result"
							class:highlighted={highlightedIndex === index}
							onclick={() => handleSelect(result)}
							onmouseenter={() => {
								highlightedIndex = index;
								keyboardSelection = false;
							}}
						>
							<span class="result-name">{formatName(result.person)}</span>
							<span class="result-years">{formatYears(result.person)}</span>
						</button>
					</li>
				{/each}
			{/if}
		</ul>
	{/if}
</div>

<style>
	.tree-search {
		position: absolute;
		top: 16px;
		left: 16px;
		width: 280px;
		z-index: 10;
	}

	.tree-search-inline {
		position: relative;
		top: auto;
		left: auto;
	}

	.search-input-wrapper {
		position: relative;
		display: flex;
		align-items: center;
	}

	.search-icon {
		position: absolute;
		left: 12px;
		color: var(--color-neutral-400);
		pointer-events: none;
	}

	.search-input {
		width: 100%;
		padding: 10px 40px 10px 36px;
		border: 1px solid var(--color-neutral-300);
		border-radius: 8px;
		font-size: 0.875rem;
		background: white;
		box-shadow: 0 1px 2px rgb(0 0 0 / 0.05);
		transition:
			border-color 150ms,
			box-shadow 150ms;
	}

	.search-hint {
		margin: 4px 2px 0;
		font-size: 0.75rem;
		color: var(--color-neutral-500);
	}

	.search-input:focus {
		outline: none;
		border-color: var(--color-primary-500);
		box-shadow: 0 0 0 3px var(--color-primary-100);
	}

	.shortcut-hint {
		position: absolute;
		right: 10px;
		padding: 2px 6px;
		font-size: 0.75rem;
		font-family: monospace;
		background: var(--color-neutral-100);
		border: 1px solid var(--color-neutral-300);
		border-radius: 4px;
		color: var(--color-neutral-500);
	}

	.search-dropdown {
		position: absolute;
		top: 100%;
		left: 0;
		right: 0;
		margin-top: 4px;
		background: white;
		border: 1px solid var(--color-neutral-200);
		border-radius: 8px;
		box-shadow: 0 4px 12px rgb(0 0 0 / 0.1);
		max-height: 320px;
		overflow-y: auto;
		list-style: none;
		padding: 0;
		margin: 0;
	}

	.search-status {
		padding: 12px 14px;
		font-size: 0.875rem;
		color: var(--color-neutral-500);
		text-align: center;
	}

	.search-result {
		display: flex;
		justify-content: space-between;
		align-items: center;
		width: 100%;
		padding: 10px 14px;
		border: none;
		background: transparent;
		text-align: left;
		cursor: pointer;
		transition: background-color 100ms;
	}

	.search-result:hover,
	.search-result.highlighted {
		background-color: var(--color-neutral-100);
	}

	.result-name {
		font-size: 0.875rem;
		color: var(--color-neutral-900);
	}

	.result-years {
		font-size: 0.75rem;
		color: var(--color-neutral-500);
	}

	li {
		list-style: none;
	}

	li:first-child .search-result {
		border-radius: 8px 8px 0 0;
	}

	li:last-child .search-result {
		border-radius: 0 0 8px 8px;
	}

	li:only-child .search-result {
		border-radius: 8px;
	}
</style>
