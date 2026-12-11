<script lang="ts">
    import { onMount } from 'svelte';
    import {
        createTreeRootView,
        deleteTreeRootView,
        getTreeRootViews,
        updateTreeRootView
    } from '$lib/api/treeRootViews';
    import TreeSearch from './TreeSearch.svelte';
    import { t } from '$lib/i18n.svelte';
    import type { FamilyTreeModel, PersonModel, TreeRootViewModel } from '$lib/types/api';

    interface Props {
        tree: FamilyTreeModel;
        onSelect: (personId: string) => void;
        onClose: () => void;
    }

    let { tree, onSelect, onClose }: Props = $props();
    let rootViews = $state<TreeRootViewModel[]>([]);
    let isLoading = $state(true);
    let loadError = $state(false);
    let actionError = $state('');
    let isCreating = $state(false);
    let isSaving = $state(false);
    let selectedPerson = $state<PersonModel | null>(null);
    let newName = $state('');
    let editingViewId = $state<string | null>(null);
    let editingName = $state('');
    let busyViewId = $state<string | null>(null);

    onMount(() => {
        void loadRootViews();
    });

    async function loadRootViews() {
        isLoading = true;
        loadError = false;
        try {
            rootViews = await getTreeRootViews(tree.id);
        } catch {
            loadError = true;
        } finally {
            isLoading = false;
        }
    }

    function formatPersonName(personId: string): string {
        const person = tree.persons.find(item => item.id === personId);
        if (!person) return t('unknown');
        return [person.firstName, person.lastName].filter(Boolean).join(' ') || t('unknown');
    }

    function handlePersonSelect(person: PersonModel) {
        selectedPerson = person;
        actionError = '';
    }

    async function handleCreate(event: SubmitEvent) {
        event.preventDefault();
        const name = newName.trim();
        if (!name) {
            actionError = t('rootViewNameRequired');
            return;
        }
        if (!selectedPerson) {
            actionError = t('rootPersonRequired');
            return;
        }

        isSaving = true;
        actionError = '';
        try {
            const created = await createTreeRootView(tree.id, {
                name,
                rootPersonId: selectedPerson.id
            });
            rootViews = [...rootViews, created];
            loadError = false;
            isCreating = false;
            selectedPerson = null;
            newName = '';
        } catch {
            actionError = t('failedToSaveRootView');
        } finally {
            isSaving = false;
        }
    }

    function startRename(view: TreeRootViewModel) {
        editingViewId = view.id;
        editingName = view.name;
        actionError = '';
    }

    async function handleRename(event: SubmitEvent, view: TreeRootViewModel) {
        event.preventDefault();
        const name = editingName.trim();
        if (!name) {
            actionError = t('rootViewNameRequired');
            return;
        }

        busyViewId = view.id;
        actionError = '';
        try {
            const updated = await updateTreeRootView(tree.id, view.id, { name });
            rootViews = rootViews.map(item => item.id === view.id ? updated : item);
            editingViewId = null;
        } catch {
            actionError = t('failedToUpdateRootView');
        } finally {
            busyViewId = null;
        }
    }

    async function handleDelete(view: TreeRootViewModel) {
        if (!window.confirm(t('deleteRootViewConfirm', { name: view.name }))) return;

        busyViewId = view.id;
        actionError = '';
        try {
            await deleteTreeRootView(tree.id, view.id);
            rootViews = rootViews.filter(item => item.id !== view.id);
        } catch {
            actionError = t('failedToDeleteRootView');
        } finally {
            busyViewId = null;
        }
    }

    function handleOpen(view: TreeRootViewModel) {
        onSelect(view.rootPersonId);
        onClose();
    }
</script>

<aside class="root-view-navigator" aria-label={t('rootViews')}>
    <div class="root-view-header">
        <span>{t('rootViews')}</span>
        <button
            type="button"
            class="close-button"
            aria-label={t('closeRootViews')}
            onclick={onClose}
        >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <line x1="18" y1="6" x2="6" y2="18"></line>
                <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
        </button>
    </div>

    <div class="root-view-content">
        <button
            type="button"
            class="create-button"
            aria-expanded={isCreating}
            disabled={isLoading}
            onclick={() => {
                isCreating = !isCreating;
                actionError = '';
            }}
        >
            {t('createRootView')}
        </button>

        {#if isCreating}
            <form class="create-form" onsubmit={handleCreate}>
                <label>
                    <span>{t('selectRootPerson')}</span>
                    <TreeSearch
                        persons={tree.persons}
                        onSelect={handlePersonSelect}
                        placeholder={t('searchPersons')}
                        inline
                    />
                </label>
                {#if selectedPerson}
                    <p class="selected-person">{formatPersonName(selectedPerson.id)}</p>
                {/if}
                <label class="name-field">
                    <span>{t('rootViewName')}</span>
                    <input
                        bind:value={newName}
                        maxlength="100"
                        placeholder={t('rootViewNamePlaceholder')}
                        required
                    />
                </label>
                <button class="save-button" type="submit" disabled={isSaving}>
                    {isSaving ? t('saving') : t('saveRootView')}
                </button>
            </form>
        {/if}

        {#if actionError}
            <p class="error-message" role="alert">{actionError}</p>
        {/if}

        {#if isLoading}
            <p class="empty-message">{t('loadingRootViews')}</p>
        {:else if loadError}
            <div class="load-error" role="alert">
                <p>{t('failedToLoadRootViews')}</p>
                <button type="button" class="text-button" onclick={() => void loadRootViews()}>
                    {t('retry')}
                </button>
            </div>
        {:else if rootViews.length === 0}
            <p class="empty-message">{t('noRootViews')}</p>
        {:else}
            <ul class="root-view-list">
                {#each rootViews as view (view.id)}
                    <li class="root-view-item">
                        {#if editingViewId === view.id}
                            <form class="rename-form" onsubmit={(event) => handleRename(event, view)}>
                                <input
                                    bind:value={editingName}
                                    maxlength="100"
                                    aria-label={t('rootViewName')}
                                    required
                                />
                                <button type="submit" class="text-button" disabled={busyViewId === view.id}>
                                    {t('saveChanges')}
                                </button>
                                <button
                                    type="button"
                                    class="text-button"
                                    onclick={() => (editingViewId = null)}
                                >
                                    {t('cancel')}
                                </button>
                            </form>
                        {:else}
                            <button
                                type="button"
                                class="open-button"
                                onclick={() => handleOpen(view)}
                            >
                                <span class="root-view-name">{view.name}</span>
                                <span class="root-person-name">{formatPersonName(view.rootPersonId)}</span>
                            </button>
                            <div class="item-actions">
                                <button
                                    type="button"
                                    class="text-button"
                                    onclick={() => startRename(view)}
                                >
                                    {t('renameRootView')}
                                </button>
                                <button
                                    type="button"
                                    class="text-button delete-button"
                                    disabled={busyViewId === view.id}
                                    onclick={() => void handleDelete(view)}
                                >
                                    {t('delete')}
                                </button>
                            </div>
                        {/if}
                    </li>
                {/each}
            </ul>
        {/if}
    </div>
</aside>

<style>
    .root-view-navigator {
        position: absolute;
        inset: 0 0 0 auto;
        z-index: 20;
        display: flex;
        width: 320px;
        height: 100%;
        flex-direction: column;
        overflow: hidden;
        border-left: 1px solid var(--color-neutral-200);
        background-color: white;
        box-shadow: -4px 0 6px -1px rgb(0 0 0 / 0.1);
        animation: slideIn 200ms ease-out;
    }

    @keyframes slideIn {
        from {
            transform: translateX(100%);
        }
        to {
            transform: translateX(0);
        }
    }

    .root-view-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        min-height: 56px;
        padding: 12px 16px;
        border-bottom: 1px solid var(--color-neutral-200);
        color: var(--color-neutral-800);
        font-size: 1.125rem;
        font-weight: 600;
    }

    .close-button {
        width: 28px;
        height: 28px;
        padding: 0;
        border: 0;
        border-radius: 6px;
        background: transparent;
        color: var(--color-neutral-500);
        place-items: center;
        cursor: pointer;
    }

    .close-button:hover {
        background: var(--color-neutral-100);
        color: var(--color-neutral-800);
    }

    .create-button:focus-visible,
    .open-button:focus-visible,
    .close-button:focus-visible {
        outline: 2px solid var(--color-primary-500);
        outline-offset: 2px;
    }

    .root-view-content {
        flex: 1;
        overflow-y: auto;
        padding: 12px 16px;
    }

    .create-button,
    .save-button {
        width: 100%;
        min-height: 38px;
        border: 1px solid var(--color-primary-600);
        border-radius: 7px;
        background: var(--color-primary-600);
        color: white;
        font-weight: 600;
        cursor: pointer;
    }

    .create-form {
        display: flex;
        flex-direction: column;
        gap: 12px;
        padding: 14px 0;
        border-bottom: 1px solid var(--color-neutral-200);
    }

    .create-form label {
        display: flex;
        flex-direction: column;
        gap: 6px;
        color: var(--color-neutral-700);
        font-size: 0.8125rem;
        font-weight: 600;
    }

    .name-field input,
    .rename-form input {
        min-height: 36px;
        padding: 6px 9px;
        border: 1px solid var(--color-neutral-300);
        border-radius: 6px;
        font: inherit;
        font-weight: 400;
    }

    .selected-person,
    .empty-message,
    .load-error {
        margin: 10px 0;
        color: var(--color-neutral-500);
        font-size: 0.8125rem;
    }

    .selected-person {
        margin: -4px 0 0;
        color: var(--color-primary-700);
    }

    .error-message {
        margin: 10px 0;
        color: var(--color-danger-700, #b91c1c);
        font-size: 0.8125rem;
    }

    .root-view-list {
        margin: 12px 0 0;
        padding: 0;
        list-style: none;
    }

    .root-view-item {
        padding: 8px 0;
        border-bottom: 1px solid var(--color-neutral-100);
    }

    .open-button {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 3px;
        width: 100%;
        padding: 8px;
        border: 0;
        border-radius: 7px;
        background: transparent;
        color: var(--color-neutral-700);
        text-align: left;
        cursor: pointer;
    }

    .open-button:hover {
        background: var(--color-neutral-100);
    }

    .root-view-name {
        font-weight: 600;
    }

    .root-person-name {
        color: var(--color-neutral-500);
        font-size: 0.75rem;
    }

    .item-actions,
    .rename-form {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 4px 8px;
    }

    .rename-form {
        flex-wrap: wrap;
    }

    .rename-form input {
        flex: 1 1 100%;
    }

    .text-button {
        padding: 2px 0;
        border: 0;
        background: transparent;
        color: var(--color-primary-700);
        font-size: 0.75rem;
        cursor: pointer;
    }

    .text-button:disabled {
        cursor: wait;
        opacity: 0.6;
    }

    .delete-button {
        color: var(--color-danger-700, #b91c1c);
    }

    @media (max-width: 639px) {
        .root-view-navigator {
            inset: 8px;
            width: auto;
            height: auto;
            border: 1px solid var(--color-neutral-200);
            border-radius: 0.75rem;
            box-shadow: 0 4px 12px rgb(0 0 0 / 0.12);
        }

        .root-view-header {
            flex: 0 0 auto;
            gap: 8px;
        }

        .root-view-header > span {
            margin-right: auto;
        }

        .close-button {
            display: grid;
            flex: 0 0 auto;
        }

        .root-view-content {
            padding: 8px;
        }

        .create-button,
        .open-button {
            min-height: 44px;
        }
    }
</style>
