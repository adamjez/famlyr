<script lang="ts">
    import { goto, invalidateAll } from "$app/navigation";
    import type { PageData } from "./$types";
    import type { PersonModel, PersonDetailModel, PersonSearchResultModel } from "$lib/types/api";
    import { getPerson, searchPersons as searchPersonsApi } from "$lib/api/persons";
    import { deleteFamilyTree } from "$lib/api/familyTree";
    import { showToast } from "$lib/stores/toast.svelte";
    import PersonDetailPanel from "$lib/components/PersonDetailPanel.svelte";
    import PersonFormPanel from "$lib/components/PersonFormPanel.svelte";
    import TreeFormPanel from "$lib/components/TreeFormPanel.svelte";
    import ConfirmDialog from "$lib/components/ConfirmDialog.svelte";
    import TreeSearch from "$lib/components/tree/TreeSearch.svelte";
    import { t } from "$lib/i18n.svelte";
    import { getTreeDetails, PERSON_PAGE_SIZE } from "$lib/api/familyTree";
    import { untrack } from "svelte";

    let { data }: { data: PageData } = $props();

    let selectedPerson: PersonModel | null = $state(null);
    let persons = $state(untrack(() => data.tree.persons));
    let hasMorePersons = $state(untrack(() => data.tree.hasMore));
    let nextPersonSkip = $state(untrack(() => data.tree.persons.length));
    let loadingMorePersons = $state(false);
    let personLoadError = $state(false);
    let personListSentinel = $state<HTMLDivElement | undefined>(undefined);
    let personFilterQuery = $state('');
    let filteredPersons = $state<PersonModel[]>([]);
    let filteredHasMore = $state(false);
    let filteredSkip = 0;
    let searchingFilteredPersons = $state(false);
    let loadingMoreFilteredPersons = $state(false);
    let filteredSearchFailed = $state(false);
    let filteredLoadFailed = $state(false);
    let filterRequestId = 0;
    let filterDebounceTimer: ReturnType<typeof setTimeout> | null = null;
    let editingPerson: PersonDetailModel | null = $state(null);
    let personToReturnTo = $state<PersonModel | null>(null);
    let showAddPerson = $state(false);
    let showEditTree = $state(false);
    let showDeleteConfirm = $state(false);
    let isDeleting = $state(false);
    let searchRef: TreeSearch | null = $state(null);
    const hasPersonFilter = $derived(personFilterQuery.trim().length > 0);
    const visiblePersons = $derived(hasPersonFilter ? filteredPersons : persons);

    $effect(() => {
        if (!hasMorePersons || loadingMorePersons || personLoadError || !personListSentinel) {
            return;
        }

        const observer = new IntersectionObserver(
            (entries) => {
                if (entries.some((entry) => entry.isIntersecting)) {
                    void loadMorePersons();
                }
            },
            { rootMargin: "300px" }
        );

        observer.observe(personListSentinel);
        return () => observer.disconnect();
    });

    async function loadMorePersons() {
        if (loadingMorePersons || !hasMorePersons) {
            return;
        }

        loadingMorePersons = true;
        personLoadError = false;
        try {
            const response = await getTreeDetails(data.tree.id, nextPersonSkip, PERSON_PAGE_SIZE);
            const existingIds = new Set(persons.map((person) => person.id));
            persons = [...persons, ...response.persons.filter((person) => !existingIds.has(person.id))];
            nextPersonSkip += response.persons.length;
            hasMorePersons = response.hasMore;
        } catch {
            personLoadError = true;
        } finally {
            loadingMorePersons = false;
        }
    }

    function toSearchPersonModel(person: PersonSearchResultModel): PersonModel {
        return {
            ...person,
            primaryPhotoUrl: null
        };
    }

    function handlePersonFilterInput() {
        filterRequestId++;
        const requestId = filterRequestId;
        const query = personFilterQuery.trim();

        if (filterDebounceTimer) {
            clearTimeout(filterDebounceTimer);
            filterDebounceTimer = null;
        }

        filteredPersons = [];
        filteredSkip = 0;
        filteredHasMore = false;
        filteredSearchFailed = false;
        filteredLoadFailed = false;

        if (query.length < 2) {
            searchingFilteredPersons = false;
            loadingMoreFilteredPersons = false;
            return;
        }

        searchingFilteredPersons = true;
        filterDebounceTimer = setTimeout(() => {
            void loadFilteredPersons(query, requestId, 0);
        }, 300);
    }

    async function loadFilteredPersons(query: string, requestId: number, skip: number) {
        try {
            const response = await searchPersonsApi(data.tree.id, query, {
                skip,
                limit: PERSON_PAGE_SIZE
            });
            if (requestId !== filterRequestId) {
                return;
            }

            const page = response.persons.map(toSearchPersonModel);
            if (skip === 0) {
                filteredPersons = page;
            } else {
                const existingIds = new Set(filteredPersons.map((person) => person.id));
                filteredPersons = [...filteredPersons, ...page.filter((person) => !existingIds.has(person.id))];
            }
            filteredSkip = skip + response.persons.length;
            filteredHasMore = response.hasMore;
        } catch {
            if (requestId === filterRequestId) {
                if (skip === 0) {
                    filteredSearchFailed = true;
                } else {
                    filteredLoadFailed = true;
                }
            }
        } finally {
            if (requestId === filterRequestId) {
                searchingFilteredPersons = false;
                loadingMoreFilteredPersons = false;
            }
        }
    }

    async function loadMoreFilteredPersons() {
        if (loadingMoreFilteredPersons || !filteredHasMore) {
            return;
        }

        loadingMoreFilteredPersons = true;
        filteredLoadFailed = false;
        await loadFilteredPersons(personFilterQuery.trim(), filterRequestId, filteredSkip);
    }

    async function refreshPersons() {
        await invalidateAll();
        persons = data.tree.persons;
        nextPersonSkip = persons.length;
        hasMorePersons = data.tree.hasMore;
        personLoadError = false;
        if (personFilterQuery.trim().length >= 2) {
            handlePersonFilterInput();
        }
    }

    function formatDate(dateString: string): string {
        return new Date(dateString).toLocaleDateString(undefined, {
            year: "numeric",
            month: "long",
            day: "numeric",
        });
    }

    function formatYearRange(): string {
        if (!data.tree.yearRange) return t('unknown');
        const { start, end } = data.tree.yearRange;
        return start === end ? `${start}` : `${start} - ${end}`;
    }

    function formatPersonName(person: PersonModel): string {
        const first = person.firstName ?? t('unknown');
        const last = person.lastName ?? "";
        return `${first} ${last}`.trim();
    }

    function getPersonYears(person: PersonModel): string {
        const birth = person.birthDate ? new Date(person.birthDate).getFullYear() : "?";
        const death = person.deathDate ? new Date(person.deathDate).getFullYear() : null;
        if (death) {
            return `${birth} - ${death}`;
        }
        return `${t('born')} ${birth}`;
    }

    function getInitials(person: PersonModel): string {
        const first = person.firstName?.[0] ?? '';
        const last = person.lastName?.[0] ?? '';
        return (first + last).toUpperCase() || '?';
    }

    function formatGender(gender: string): string {
        if (gender === 'Male') return t('male');
        if (gender === 'Female') return t('female');
        if (gender === 'Other') return t('other');
        return t('unknownGender');
    }

    function selectPerson(person: PersonModel) {
        selectedPerson = person;
    }

    function closePanel() {
        selectedPerson = null;
    }

    function openAddPerson() {
        showAddPerson = true;
    }

    function closeFormPanel() {
        const shouldRestorePerson = editingPerson !== null;
        showAddPerson = false;
        editingPerson = null;
        if (shouldRestorePerson) {
            selectedPerson = personToReturnTo;
            personToReturnTo = null;
        }
    }

    async function openEditPerson() {
        if (!selectedPerson) return;
        const personToEdit = selectedPerson;
        const personDetail = await getPerson(data.tree.id, personToEdit.id);
        personToReturnTo = personToEdit;
        editingPerson = personDetail;
        selectedPerson = null;
    }

    function toPersonModel(person: PersonDetailModel): PersonModel {
        return {
            id: person.id,
            firstName: person.firstName,
            lastName: person.lastName,
            gender: person.gender as PersonModel['gender'],
            birthDate: person.birthDate,
            deathDate: person.deathDate,
            primaryPhotoUrl: person.photos.find((photo) => photo.isPrimary)?.imageUrl ?? null
        };
    }

    async function handlePersonSaved(savedPerson: PersonDetailModel) {
        const editedPersonId = editingPerson?.id;
        closeFormPanel();
        await refreshPersons();
        if (editedPersonId) {
            selectedPerson = persons.find((person) => person.id === editedPersonId) ?? toPersonModel(savedPerson);
        }
        showToast(editedPersonId ? t('personUpdated') : t('personAdded'));
    }

    function handleSearchSelect(person: PersonModel) {
        selectedPerson = person;
    }

    async function handleTreeSaved() {
        showEditTree = false;
        await invalidateAll();
        showToast(t('treeUpdated'));
    }

    async function handlePersonDeleted() {
        selectedPerson = null;
        await refreshPersons();
    }

    async function handlePersonMerged(personId: string) {
        selectedPerson = null;
        await refreshPersons();
        const mergedPerson = persons.find((person) => person.id === personId);
        if (mergedPerson) {
            selectedPerson = mergedPerson;
        }
    }

    async function handleDeleteTree() {
        isDeleting = true;
        try {
            await deleteFamilyTree(data.tree.id);
            showToast(t('treeDeleted'));
            goto('/');
        } catch (e) {
            showToast(e instanceof Error ? e.message : t('failedToDeleteTree'), 'error');
            showDeleteConfirm = false;
        } finally {
            isDeleting = false;
        }
    }

    function handleGlobalKeydown(event: KeyboardEvent) {
        if (
            event.target instanceof HTMLInputElement ||
            event.target instanceof HTMLTextAreaElement
        ) {
            return;
        }

        if (event.key === '/') {
            event.preventDefault();
            searchRef?.focus();
        }
    }
</script>

<svelte:window onkeydown={handleGlobalKeydown} />

<svelte:head>
    <title>{data.tree.name} - Famlyr</title>
</svelte:head>

<div class="space-y-8">
    <!-- Breadcrumb -->
    <nav class="flex items-center gap-2 text-sm text-neutral-500">
        <a href="/" class="hover:text-primary-600 transition-colors">{t('familyTrees')}</a>
        <span>/</span>
        <span class="text-neutral-900">{data.tree.name}</span>
    </nav>

    <!-- Header Section -->
    <div>
        <div class="flex items-start justify-between">
            <div class="flex items-start gap-3">
                <div>
                    <h1>{data.tree.name}</h1>
                    {#if data.tree.description}
                        <p class="mt-2 text-neutral-600">{data.tree.description}</p>
                    {/if}
                </div>
                <div class="flex gap-1 flex-shrink-0">
                    <button
                        class="icon-btn"
                        onclick={() => showEditTree = true}
                        title={t('editTree')}
                        aria-label={t('editTree')}
                    >
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                            <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                        </svg>
                    </button>
                    <button
                        class="icon-btn icon-btn-danger"
                        onclick={() => showDeleteConfirm = true}
                        title={t('deleteTree')}
                        aria-label={t('deleteTree')}
                    >
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <polyline points="3 6 5 6 21 6" />
                            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                        </svg>
                    </button>
                </div>
            </div>
            <div class="flex flex-col sm:flex-row gap-2 sm:gap-3 flex-shrink-0">
                <button class="btn btn-secondary whitespace-nowrap" onclick={openAddPerson}>{t('addPerson')}</button>
                <a href="/trees/{data.tree.id}/statistics" class="btn btn-secondary whitespace-nowrap">{t('statistics')}</a>
                <a href="/tree/{data.tree.id}" class="btn btn-primary whitespace-nowrap">{t('viewTree')}</a>
            </div>
        </div>
        <div class="mt-4 flex gap-6 text-sm text-neutral-500">
            <span>{t('created')}: {formatDate(data.tree.createdAt)}</span>
            <span>{t('updated')}: {formatDate(data.tree.updatedAt)}</span>
        </div>
    </div>

    <!-- Statistics Section -->
    <div class="flex gap-6">
        <div class="card flex-1 text-center">
            <p class="text-3xl font-bold text-primary-600">{data.tree.personCount}</p>
            <p class="mt-1 text-sm text-neutral-500">
                {data.tree.personCount === 1 ? t('person') : t('persons')}
            </p>
        </div>
        <div class="card flex-1 text-center">
            <p class="text-3xl font-bold text-primary-600">{formatYearRange()}</p>
            <p class="mt-1 text-sm text-neutral-500">{t('yearRange')}</p>
        </div>
    </div>

    <!-- Persons List Section -->
    <div>
        <div class="flex items-center justify-between gap-4">
            <h2 class="text-xl font-semibold">{t('persons')}</h2>
            {#if data.tree.personCount > 0}
                <div class="w-72">
                    <TreeSearch
                        bind:this={searchRef}
                        persons={persons}
                        treeId={data.tree.id}
                        onSelect={handleSearchSelect}
                        inline={true}
                    />
                </div>
            {/if}
        </div>

        {#if data.tree.personCount > 0}
            <div class="mt-4 flex max-w-md items-end gap-2">
                <div class="flex-1">
                    <label for="person-filter" class="mb-1 block text-sm text-neutral-600">
                        {t('filterPersons')}
                    </label>
                    <input
                        id="person-filter"
                        type="search"
                        value={personFilterQuery}
                        oninput={(event) => {
                            personFilterQuery = event.currentTarget.value;
                            handlePersonFilterInput();
                        }}
                        placeholder={t('filterPersons')}
                        aria-label={t('filterPersons')}
                        class="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
                    />
                </div>
                {#if personFilterQuery}
                    <button
                        type="button"
                        class="btn btn-secondary whitespace-nowrap"
                        onclick={() => {
                            personFilterQuery = '';
                            handlePersonFilterInput();
                        }}
                    >
                        {t('clearPersonFilter')}
                    </button>
                {/if}
            </div>
        {/if}

        {#if data.tree.personCount === 0}
            <div class="card mt-4 text-center py-8">
                <p class="text-neutral-500">{t('noPersons')}</p>
            </div>
        {:else}
            {#if hasPersonFilter}
                {#if personFilterQuery.trim().length < 2}
                    <p class="mt-4 text-sm text-neutral-500" role="status">{t('searchMinLength')}</p>
                {:else if searchingFilteredPersons && filteredPersons.length === 0}
                    <p class="mt-4 text-sm text-neutral-500" role="status">{t('searching')}</p>
                {:else if filteredSearchFailed}
                    <div class="mt-4 text-center">
                        <p class="mb-3 text-sm text-red-600" role="alert">{t('searchFailed')}</p>
                        <button class="btn btn-secondary" onclick={handlePersonFilterInput}>{t('retry')}</button>
                    </div>
                {:else if filteredPersons.length === 0}
                    <p class="mt-4 text-center text-sm text-neutral-500">{t('noPersonsFound')}</p>
                {/if}
            {/if}

            {#if visiblePersons.length > 0}
                <div class="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {#each visiblePersons as person (person.id)}
                        <button
                            class="card-interactive text-left"
                            onclick={() => selectPerson(person)}
                        >
                            <div class="person-card-content">
                                {#if person.primaryPhotoUrl}
                                    <img
                                        src={person.primaryPhotoUrl}
                                        alt=""
                                        class="person-card-photo"
                                    />
                                {:else}
                                    <div class="person-card-avatar" data-gender={person.gender}>
                                        {getInitials(person)}
                                    </div>
                                {/if}
                                <div class="person-card-info">
                                    <p class="font-medium text-neutral-900">{formatPersonName(person)}</p>
                                    <p class="mt-1 text-sm text-neutral-500">{getPersonYears(person)}</p>
                                    <span class="mt-2 inline-block text-xs px-2 py-0.5 rounded-full bg-neutral-100 text-neutral-600">
                                        {formatGender(person.gender)}
                                    </span>
                                </div>
                            </div>
                        </button>
                    {/each}
                </div>
            {/if}
            {#if hasPersonFilter}
                {#if filteredHasMore && !filteredSearchFailed}
                    <div class="py-4 text-center">
                        {#if filteredLoadFailed}
                            <p class="mb-3 text-sm text-red-600" role="alert">{t('failedToLoadPersons')}</p>
                            <button class="btn btn-secondary" onclick={loadMoreFilteredPersons}>{t('retry')}</button>
                        {:else if loadingMoreFilteredPersons}
                            <p class="text-sm text-neutral-500" role="status">{t('loadingMorePersons')}</p>
                        {:else}
                            <button class="btn btn-secondary" onclick={loadMoreFilteredPersons}>{t('loadMorePersons')}</button>
                        {/if}
                    </div>
                {/if}
            {:else if hasMorePersons}
                <div class="py-4 text-center">
                    {#if personLoadError}
                        <p class="mb-3 text-sm text-red-600" role="alert">{t('failedToLoadPersons')}</p>
                        <button class="btn btn-secondary" onclick={loadMorePersons}>{t('retry')}</button>
                    {:else if loadingMorePersons}
                        <p class="text-sm text-neutral-500" role="status">{t('loadingMorePersons')}</p>
                    {:else}
                        <button class="btn btn-secondary" onclick={loadMorePersons}>{t('loadMorePersons')}</button>
                    {/if}
                    <div bind:this={personListSentinel} aria-hidden="true" class="h-px"></div>
                </div>
            {/if}
        {/if}
    </div>
</div>

<!-- Person Detail Panel -->
{#if selectedPerson}
    <PersonDetailPanel
        person={selectedPerson}
        treeId={data.tree.id}
        onClose={closePanel}
        onSelectPerson={selectPerson}
        onEdit={openEditPerson}
        onRelationshipChange={() => invalidateAll()}
        onDelete={handlePersonDeleted}
        onMerge={handlePersonMerged}
    />
{/if}

<!-- Person Form Panel (Add/Edit) -->
{#if showAddPerson}
    <PersonFormPanel
        treeId={data.tree.id}
        onClose={closeFormPanel}
        onSave={handlePersonSaved}
    />
{:else if editingPerson}
    <PersonFormPanel
        treeId={data.tree.id}
        person={editingPerson}
        onClose={closeFormPanel}
        onSave={handlePersonSaved}
    />
{/if}

<!-- Tree Form Panel (Edit) -->
{#if showEditTree}
    <TreeFormPanel
        tree={data.tree}
        onClose={() => showEditTree = false}
        onSave={handleTreeSaved}
    />
{/if}

<!-- Delete Confirmation Dialog -->
{#if showDeleteConfirm}
    <ConfirmDialog
        title={t('deleteTree')}
        message={t('deleteTreeConfirm', { name: data.tree.name, count: data.tree.personCount })}
        confirmText={t('delete')}
        confirmVariant="danger"
        isLoading={isDeleting}
        onConfirm={handleDeleteTree}
        onCancel={() => showDeleteConfirm = false}
    />
{/if}

<style>
    .icon-btn {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 36px;
        height: 36px;
        border-radius: 8px;
        border: none;
        background-color: transparent;
        color: var(--color-neutral-500);
        cursor: pointer;
        transition: all 150ms;
    }

    .icon-btn:hover {
        background-color: var(--color-neutral-100);
        color: var(--color-neutral-700);
    }

    .icon-btn-danger:hover {
        background-color: var(--color-error-50, #fef2f2);
        color: var(--color-error-600, #dc2626);
    }

    .person-card-content {
        display: flex;
        gap: 12px;
        align-items: flex-start;
    }

    .person-card-photo {
        width: 48px;
        height: 48px;
        border-radius: 4px;
        object-fit: cover;
        flex-shrink: 0;
    }

    .person-card-avatar {
        width: 48px;
        height: 48px;
        border-radius: 4px;
        display: flex;
        align-items: center;
        justify-content: center;
        font-weight: 600;
        font-size: 1rem;
        color: white;
        flex-shrink: 0;
    }

    .person-card-avatar[data-gender="Male"] { background-color: #525f80; }
    .person-card-avatar[data-gender="Female"] { background-color: #9a8a6c; }
    .person-card-avatar[data-gender="Other"] { background-color: #317876; }
    .person-card-avatar[data-gender="Unknown"] { background-color: #868e96; }

    .person-card-info {
        flex: 1;
        min-width: 0;
    }
</style>
