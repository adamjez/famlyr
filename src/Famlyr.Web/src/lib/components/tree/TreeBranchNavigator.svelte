<script lang="ts">
    import { buildFamilyBranches, type Branch } from '$lib/services/tree/branchNavigator';
    import type { FamilyTreeModel, PersonModel } from '$lib/types/api';
    import { t } from '$lib/i18n.svelte';

    interface Props {
        tree: FamilyTreeModel;
        onSelect: (personId: string) => void;
        onClose: () => void;
    }

    let { tree, onSelect, onClose }: Props = $props();
    let mode = $state<'surname' | 'family'>('surname');

    function buildSurnameBranches(persons: PersonModel[]): Branch[] {
        const groups = new Map<string, PersonModel[]>();

        for (const person of persons) {
            const normalizedName = person.lastName?.trim().toLocaleLowerCase();
            const key = normalizedName || '__unknown__';
            const group = groups.get(key) ?? [];
            group.push(person);
            groups.set(key, group);
        }

        return [...groups.entries()]
            .map(([key, members]) => {
                const first = members
                    .slice()
                    .sort((a, b) => (a.birthDate ?? '').localeCompare(b.birthDate ?? ''))[0];
                const label = key === '__unknown__'
                    ? t('unknownSurname')
                    : members[0].lastName?.trim() || t('unknownSurname');

                return {
                    id: key,
                    label,
                    count: members.length,
                    representativeId: first.id
                };
            })
            .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
    }

    const branches = $derived.by(() => {
        if (mode === 'surname') {
            return buildSurnameBranches(tree.persons);
        }

        return buildFamilyBranches(tree.persons, tree.relationships).map((branch) => ({
            ...branch,
            label: branch.label
                .replaceAll('Unknown name', t('unknownPerson'))
                .replaceAll('Unknown family', t('unknownSurname'))
        }));
    });

    function selectBranch(branch: Branch) {
        onSelect(branch.representativeId);
        onClose();
    }
</script>

<aside class="branch-navigator" aria-label={t('treeBranches')}>
    <div class="branch-header">
        <span>{t('branches')}</span>
        <div class="branch-modes" aria-label={t('branchGrouping')}>
            <button
                type="button"
                class:active={mode === 'surname'}
                aria-pressed={mode === 'surname'}
                onclick={() => (mode = 'surname')}
            >
                {t('surnames')}
            </button>
            <button
                type="button"
                class:active={mode === 'family'}
                aria-pressed={mode === 'family'}
                onclick={() => (mode = 'family')}
            >
                {t('rootFamilies')}
            </button>
        </div>
        <button
            type="button"
            class="close-button"
            aria-label={t('hideFamilyBranches')}
            onclick={onClose}
        >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <line x1="18" y1="6" x2="6" y2="18"></line>
                <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
        </button>
    </div>

    <div class="branch-list">
        {#each branches.slice(0, 8) as branch}
            <button
                type="button"
                class="branch-item"
                onclick={() => selectBranch(branch)}
            >
                <span class="branch-name">{branch.label}</span>
                <span class="branch-count">{branch.count}</span>
            </button>
        {/each}
    </div>
</aside>

<style>
    .branch-navigator {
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

    .branch-header {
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

    .branch-modes {
        display: flex;
        gap: 3px;
        margin-left: auto;
    }

    .branch-modes button {
        height: 28px;
        padding: 0 7px;
        border: 0;
        border-radius: 6px;
        background: transparent;
        color: var(--color-neutral-600);
        font-size: 11px;
        cursor: pointer;
    }

    .branch-modes button.active {
        background: var(--color-primary-100);
        color: var(--color-primary-700);
    }

    .branch-modes button:focus-visible,
    .branch-item:focus-visible,
    .close-button:focus-visible {
        outline: 2px solid var(--color-primary-500);
        outline-offset: 2px;
    }

    .branch-list {
        flex: 1;
        overflow-y: auto;
        padding: 12px 16px;
    }

    .branch-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        width: 100%;
        min-height: 36px;
        padding: 6px 8px;
        border: 0;
        border-radius: 7px;
        background: transparent;
        color: var(--color-neutral-700);
        text-align: left;
        cursor: pointer;
    }

    .branch-item:hover {
        background: var(--color-neutral-100);
    }

    .branch-name {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .branch-count {
        flex: 0 0 auto;
        margin-left: 8px;
        color: var(--color-neutral-500);
        font-variant-numeric: tablining-nums;
    }

    @media (max-width: 639px) {
        .branch-navigator {
            inset: 8px;
            width: auto;
            height: auto;
            border: 1px solid var(--color-neutral-200);
            border-radius: 0.75rem;
            box-shadow: 0 4px 12px rgb(0 0 0 / 0.12);
        }

        .branch-header {
            flex: 0 0 auto;
            gap: 8px;
        }

        .branch-header > span {
            margin-right: auto;
        }

        .close-button {
            display: grid;
            flex: 0 0 auto;
        }

        .branch-list {
            padding: 8px;
        }

        .branch-item {
            min-height: 48px;
        }
    }
</style>
