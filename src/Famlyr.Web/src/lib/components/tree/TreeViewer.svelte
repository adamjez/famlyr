<script lang="ts">
    import { goto, invalidateAll } from '$app/navigation';
    import TreeCanvas from './TreeCanvas.svelte';
    import TreeControls from './TreeControls.svelte';
    import TreeSearch from './TreeSearch.svelte';
    import TreeMiniMap from './TreeMiniMap.svelte';
    import TreeRootViewNavigator from './TreeRootViewNavigator.svelte';
    import PersonDetailPanel from './PersonDetailPanel.svelte';
    import { treeViewState } from '$lib/stores/treeView.svelte';
    import { t } from '$lib/i18n.svelte';
    import type { FamilyTreeModel, PersonModel } from '$lib/types/api';

    interface Props {
        tree: FamilyTreeModel;
        initialFocusPersonId?: string | null;
    }

    const MINI_MAP_DEFAULT_VISIBILITY_LIMIT = 1_000;

    let { tree, initialFocusPersonId = null }: Props = $props();

    let canvasRef: TreeCanvas | null = $state(null);
    let searchRef: TreeSearch | null = $state(null);
    let miniMapVisibilityOverride = $state<boolean | null>(null);
    const showMiniMap = $derived(
        miniMapVisibilityOverride ?? tree.persons.length <= MINI_MAP_DEFAULT_VISIBILITY_LIMIT
    );
    let showMobileMiniMap = $state(false);
    let showRootViews = $state(false);
    let activeTreeId: string | null = null;

    $effect(() => {
        if (tree.id === activeTreeId) return;

        activeTreeId = tree.id;
        miniMapVisibilityOverride = null;
        showMobileMiniMap = false;
        showRootViews = false;
    });

    $effect(() => {
        if (treeViewState.selectedPersonId) {
            showRootViews = false;
        }
    });

    function handleFocus(personId: string) {
        canvasRef?.setFocusPerson(personId);
    }

    function handleRootViewSelect(personId: string) {
        canvasRef?.setRootPerson(personId);
    }

    function handleToggleRootViews() {
        if (showRootViews) {
            showRootViews = false;
            return;
        }

        treeViewState.selectPerson(null);
        showMobileMiniMap = false;
        showRootViews = true;
    }

    function handleToggleFold(personId: string) {
        canvasRef?.toggleFold(personId);
    }

    async function handlePersonMerged(personId: string) {
        await goto(`/tree/${tree.id}?focus=${encodeURIComponent(personId)}`, { replaceState: true });
        await invalidateAll();
    }

    function handleShowWholeTree() {
        canvasRef?.showWholeTree();
    }

    function handleSearchSelect(person: PersonModel) {
        canvasRef?.setFocusPerson(person.id);
        treeViewState.selectPerson(person.id);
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

<div class="tree-viewer">
    <div class="tree-viewport">
        <TreeCanvas bind:this={canvasRef} {tree} {initialFocusPersonId} />
    </div>

    <TreeSearch
        bind:this={searchRef}
        persons={tree.persons}
        onSelect={handleSearchSelect}
    />

    {#if showRootViews}
        <TreeRootViewNavigator
            {tree}
            onClose={() => (showRootViews = false)}
            onSelect={handleRootViewSelect}
        />
    {/if}

    <TreeControls onShowWholeTree={handleShowWholeTree} />

    {#if showMiniMap || showMobileMiniMap}
        <TreeMiniMap
            mobileOpen={showMobileMiniMap}
            onClose={() => {
                miniMapVisibilityOverride = false;
                showMobileMiniMap = false;
            }}
        />
    {/if}

    {#if !showMiniMap}
        <button
            class="mini-map-toggle"
            type="button"
            aria-label="Show mini-map"
            onclick={() => (miniMapVisibilityOverride = true)}
        >
            Map
        </button>
    {/if}

    {#if !showRootViews && !showMobileMiniMap}
        <div class="mobile-navigation-buttons">
            <button
                class="mobile-mini-map-toggle"
                type="button"
                aria-label="Show mini-map"
                aria-expanded={showMobileMiniMap}
                onclick={() => {
                    showRootViews = false;
                    showMobileMiniMap = true;
                }}
            >
                Map
            </button>
            <button
                class="mobile-root-views-toggle"
                type="button"
                aria-label={t('showRootViews')}
                aria-expanded={showRootViews}
                onclick={handleToggleRootViews}
            >
                {t('rootViews')}
            </button>
        </div>
    {/if}

    {#if !showRootViews}
        <button
            class="root-views-toggle"
            type="button"
            aria-label={t('showRootViews')}
            aria-expanded={showRootViews}
            onclick={handleToggleRootViews}
        >
            {t('rootViews')}
        </button>
    {/if}

    {#if treeViewState.selectedPerson && treeViewState.selectedNode}
        <PersonDetailPanel
            person={treeViewState.selectedPerson}
            node={treeViewState.selectedNode}
            {tree}
            onClose={() => treeViewState.selectPerson(null)}
            onFocus={handleFocus}
            onToggleFold={handleToggleFold}
            onMerge={handlePersonMerged}
        />
    {/if}
</div>

<style>
    .tree-viewer {
        position: relative;
        width: 100%;
        height: auto;
        min-height: 28rem;
        flex: 1;
        border-radius: 0.75rem;
        overflow: hidden;
        border: 1px solid var(--color-neutral-200);
        background-color: var(--color-neutral-50);
    }

    .tree-viewer:fullscreen {
        height: 100dvh;
        width: 100vw;
        border-radius: 0;
        border: none;
    }

    .tree-viewport {
        width: 100%;
        height: 100%;
    }

    .mini-map-toggle {
        position: absolute;
        right: 64px;
        bottom: 16px;
        z-index: 11;
        height: 40px;
        padding: 0 12px;
        border: 1px solid var(--color-neutral-300);
        border-radius: 8px;
        background: white;
        color: var(--color-neutral-700);
        box-shadow: 0 1px 2px rgb(0 0 0 / 0.05);
        cursor: pointer;
    }

    .root-views-toggle {
        position: absolute;
        left: 16px;
        bottom: 16px;
        z-index: 11;
        height: 40px;
        padding: 0 12px;
        border: 1px solid var(--color-neutral-300);
        border-radius: 8px;
        background: white;
        color: var(--color-neutral-700);
        box-shadow: 0 1px 2px rgb(0 0 0 / 0.05);
        cursor: pointer;
    }

    .mini-map-toggle:focus-visible {
        outline: 2px solid var(--color-primary-500);
        outline-offset: 2px;
    }

    .root-views-toggle:focus-visible {
        outline: 2px solid var(--color-primary-500);
        outline-offset: 2px;
    }

    .mobile-mini-map-toggle {
        display: none;
    }

    .mobile-root-views-toggle {
        display: none;
    }

    .mobile-navigation-buttons {
        display: none;
    }

    @media (max-width: 639px) {
        .mini-map-toggle {
            display: none;
        }

        .root-views-toggle {
            display: none;
        }

        .mobile-navigation-buttons {
            position: absolute;
            left: 16px;
            bottom: 16px;
            z-index: 12;
            display: flex;
            gap: 8px;
        }

        .mobile-mini-map-toggle,
        .mobile-root-views-toggle {
            display: block;
            height: 40px;
            padding: 0 12px;
            border: 1px solid var(--color-neutral-300);
            border-radius: 8px;
            background: white;
            color: var(--color-neutral-700);
            box-shadow: 0 1px 2px rgb(0 0 0 / 0.05);
            cursor: pointer;
        }

        .mobile-mini-map-toggle:focus-visible {
            outline: 2px solid var(--color-primary-500);
            outline-offset: 2px;
        }

        .mobile-root-views-toggle:focus-visible {
            outline: 2px solid var(--color-primary-500);
            outline-offset: 2px;
        }
    }
</style>
