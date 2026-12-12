<script lang="ts">
    import { onMount, onDestroy, untrack } from 'svelte';
    import { TreeRenderer } from '$lib/services/tree/treeRenderer';
    import { TreeLayoutWorker } from '$lib/services/tree/treeLayoutWorker';
    import { stabilizeLayout } from '$lib/services/tree/layoutEngine';
    import { treeViewState } from '$lib/stores/treeView.svelte';
    import { createGestureHandler } from '$lib/services/tree/gestureHandler';
    import { t } from '$lib/i18n.svelte';
    import { getLODLevel, type LODLevel } from '$lib/types/tree';
    import type { FamilyTreeModel } from '$lib/types/api';
    import type { TreeLayout } from '$lib/types/tree';

    interface Props {
        tree: FamilyTreeModel;
        initialFocusPersonId?: string | null;
    }

    let { tree, initialFocusPersonId = null }: Props = $props();

    let canvasElement: HTMLCanvasElement;
    let containerElement: HTMLDivElement;
    let renderer: TreeRenderer | null = null;
    let layoutWorker: TreeLayoutWorker | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let allFamilyFoldGroupIds: string[] = [];
    let isDestroyed = false;

    let isDragging = false;
    let lastPointerX = 0;
    let lastPointerY = 0;
    let currentLOD: LODLevel = 3;
    let isLayoutUpdating = $state(true);
    let isLayoutError = $state(false);
    let layoutRecalculationPending = false;
    let layoutRecalculationTask: Promise<void> | null = null;
    let forcePendingRecalculation = false;
    let previousLayoutForFold: TreeLayout | null = null;
    const COARSE_FULL_TREE_LIMIT = 1_000;

    function findViewportCenterNodeId(layout: TreeLayout, x: number, y: number, zoom: number): string | null {
        const centerX = -x / zoom;
        const centerY = -y / zoom;
        let closestId: string | null = null;
        let closestDistance = Infinity;

        for (const node of layout.nodes.values()) {
            if (!node.isVisible) continue;

            const distance = Math.hypot(
                node.position.x + node.width / 2 - centerX,
                node.position.y + node.height / 2 - centerY
            );
            if (distance < closestDistance) {
                closestId = node.id;
                closestDistance = distance;
            }
        }

        return closestId;
    }

    function reportLayoutError(error: unknown) {
        isLayoutError = true;
        console.error('Failed to calculate family tree layout', error);
    }

    function recalculateLayout(forceRecalc = false): Promise<void> {
        if (!treeViewState.tree || !renderer || !layoutWorker || isDestroyed) {
            return Promise.resolve();
        }

        if (getLODLevel(treeViewState.viewport.zoom) === currentLOD && !forceRecalc) {
            renderer.updateViewport(treeViewState.viewport);
            return Promise.resolve();
        }

        forcePendingRecalculation ||= forceRecalc;
        if (layoutRecalculationPending) {
            return layoutRecalculationTask ?? Promise.resolve();
        }

        layoutRecalculationPending = true;
        isLayoutUpdating = true;
        isLayoutError = false;
        layoutRecalculationTask = processLayoutRecalculations();
        return layoutRecalculationTask;
    }

    async function processLayoutRecalculations() {
        try {
            while (!isDestroyed && renderer && layoutWorker && treeViewState.tree) {
                const currentTree = treeViewState.tree;
                const currentRenderer = renderer;
                const currentWorker = layoutWorker;
                const focusId = treeViewState.focusedPersonId;
                const targetLOD = getLODLevel(treeViewState.viewport.zoom);
                const lodChanged = targetLOD !== currentLOD;
                const preserveViewport = treeViewState.hasViewportInteraction;
                const shouldForceRecalculation = forcePendingRecalculation;
                const foldPreviousLayout = previousLayoutForFold;
                previousLayoutForFold = null;
                forcePendingRecalculation = false;

                if (targetLOD === currentLOD && !shouldForceRecalculation) {
                    currentRenderer.updateViewport(treeViewState.viewport);
                    break;
                }

                const viewport = treeViewState.viewport;
                const anchorId = lodChanged && preserveViewport && treeViewState.layout
                    ? untrack(() => findViewportCenterNodeId(
                        treeViewState.layout!,
                        viewport.x,
                        viewport.y,
                        viewport.zoom
                    ))
                    : null;
                const calculatedLayout = await currentWorker.calculate({
                    focusPersonId: focusId,
                    descendantsOnly: treeViewState.focusedPersonDescendantsOnly,
                    expandedFamilyIds: Array.from(treeViewState.expandedFamilyIds),
                    lod: targetLOD,
                    compactOverview: !focusId
                        && currentTree.persons.length > COARSE_FULL_TREE_LIMIT
                        && targetLOD === 1
                });

                if (
                    isDestroyed
                    || currentWorker !== layoutWorker
                    || currentRenderer !== renderer
                ) {
                    break;
                }

                if (getLODLevel(treeViewState.viewport.zoom) !== targetLOD || forcePendingRecalculation) {
                    continue;
                }

                const shouldAnimateFold = !!foldPreviousLayout && !lodChanged;
                const layout = shouldAnimateFold && foldPreviousLayout
                    ? stabilizeLayout(foldPreviousLayout, calculatedLayout)
                    : calculatedLayout;
                treeViewState.setLayout(layout);
                if (lodChanged && !preserveViewport) {
                    treeViewState.fitToScreen();
                    treeViewState.zoomToFocusedPerson(false);
                    if (getLODLevel(treeViewState.viewport.zoom) !== targetLOD) {
                        currentLOD = targetLOD;
                        continue;
                    }
                }

                currentLOD = targetLOD;
                const latestViewport = treeViewState.viewport;
                const anchor = anchorId ? layout.nodes.get(anchorId) : null;
                if (lodChanged && preserveViewport && anchor?.isVisible) {
                    treeViewState.setViewport({
                        x: -(anchor.position.x + anchor.width / 2) * latestViewport.zoom,
                        y: -(anchor.position.y + anchor.height / 2) * latestViewport.zoom
                    });
                }
                currentRenderer.setLOD(currentLOD);
                currentRenderer.render(layout, treeViewState.viewport, shouldAnimateFold);
                currentRenderer.updateViewport(treeViewState.viewport);
            }
        } catch (error) {
            if (!isDestroyed) {
                reportLayoutError(error);
            }
        } finally {
            layoutRecalculationPending = false;
            layoutRecalculationTask = null;
            isLayoutUpdating = false;
        }
    }

    function handleFoldToggle(familyId: string) {
        if (!previousLayoutForFold) {
            previousLayoutForFold = treeViewState.layout;
        }
        treeViewState.toggleFamilyExpanded(familyId);
        void recalculateLayout(true);
    }

    export async function setFocusPerson(personId: string) {
        previousLayoutForFold = null;
        treeViewState.setFocusPerson(personId);
        await recalculateLayout(true);
        if (!isLayoutError) {
            treeViewState.zoomToFocusedPerson();
        }
    }

    export async function setRootPerson(personId: string) {
        const worker = layoutWorker;
        if (!worker) return;

        try {
            const expandedFamilyIds = await worker.getRootFamilyFoldGroupIds(personId);
            if (isDestroyed || worker !== layoutWorker) return;

            previousLayoutForFold = null;
            treeViewState.setFocusPerson(personId, true);
            treeViewState.resetFoldState(expandedFamilyIds);
            await recalculateLayout(true);
            if (isLayoutError) return;

            treeViewState.fitToScreen();
            renderer?.updateViewport(treeViewState.viewport);
        } catch (error) {
            if (!isDestroyed) {
                reportLayoutError(error);
            }
        }
    }

    export function toggleFold(familyId: string) {
        handleFoldToggle(familyId);
    }

    export async function showWholeTree() {
        previousLayoutForFold = null;
        treeViewState.setFocusPerson(null);
        treeViewState.selectPerson(null);
        treeViewState.resetFoldState(allFamilyFoldGroupIds);
        await recalculateLayout(true);
        if (isLayoutError) return;

        treeViewState.fitToScreen();
        renderer?.updateViewport(treeViewState.viewport);
    }

    const gestureHandler = createGestureHandler({
        onPan: (deltaX, deltaY) => {
            treeViewState.pan(deltaX, deltaY);
        },
        onZoom: (newZoom, centerX, centerY) => {
            treeViewState.zoom(newZoom, centerX, centerY);
        }
    });

    onMount(async () => {
        if (!canvasElement || !containerElement) return;

        const width = containerElement.clientWidth;
        const height = containerElement.clientHeight;

        treeViewState.setViewport({ width, height });
        const focusPersonId = initialFocusPersonId
            && tree.persons.some(person => person.id === initialFocusPersonId)
            ? initialFocusPersonId
            : null;
        treeViewState.setFocusPerson(focusPersonId);
        treeViewState.selectPerson(focusPersonId);
        treeViewState.setTree(tree);

        currentLOD = !focusPersonId && tree.persons.length > COARSE_FULL_TREE_LIMIT
            ? 1
            : getLODLevel(treeViewState.viewport.zoom);
        const useCompactOverview = !focusPersonId
            && tree.persons.length > COARSE_FULL_TREE_LIMIT
            && currentLOD === 1;

        try {
            layoutWorker = new TreeLayoutWorker();
            const currentWorker = layoutWorker;
            const initialization = await currentWorker.initialize(
                tree,
                focusPersonId,
                treeViewState.focusedPersonDescendantsOnly,
                currentLOD,
                useCompactOverview
            );
            if (isDestroyed || currentWorker !== layoutWorker) return;

            allFamilyFoldGroupIds = initialization.allFamilyFoldGroupIds;
            treeViewState.resetFoldState(initialization.initialExpandedFamilyIds);
            let layout = initialization.layout;
            treeViewState.setLayout(layout);
            treeViewState.fitToScreen();
            treeViewState.zoomToFocusedPerson();

            const fittedLOD = getLODLevel(treeViewState.viewport.zoom);
            if (fittedLOD !== currentLOD) {
                currentLOD = fittedLOD;
                layout = await currentWorker.calculate({
                    focusPersonId,
                    descendantsOnly: treeViewState.focusedPersonDescendantsOnly,
                    expandedFamilyIds: initialization.initialExpandedFamilyIds,
                    lod: currentLOD,
                    compactOverview: !focusPersonId
                        && tree.persons.length > COARSE_FULL_TREE_LIMIT
                        && currentLOD === 1
                });
                if (isDestroyed || currentWorker !== layoutWorker) return;
                treeViewState.setLayout(layout);
            }

            renderer = new TreeRenderer({
                onNodeClick: (nodeId) => {
                    treeViewState.selectPerson(nodeId);
                },
                onFoldToggle: (nodeId) => {
                    handleFoldToggle(nodeId);
                }
            });
            renderer.setLOD(currentLOD);

            await renderer.initialize(canvasElement, width, height);
            if (isDestroyed) return;

            renderer.render(layout, treeViewState.viewport);

            resizeObserver = new ResizeObserver((entries) => {
                const entry = entries[0];
                if (entry) {
                    const { width, height } = entry.contentRect;
                    if (width <= 0 || height <= 0) return;

                    treeViewState.resizeViewport(width, height);
                    renderer?.resize(width, height);
                    renderer?.updateViewport(treeViewState.viewport);
                }
            });
            resizeObserver.observe(containerElement);

            // Register touch events with passive: false to allow preventDefault()
            containerElement.addEventListener('touchstart', handleTouchStart, { passive: false });
            containerElement.addEventListener('touchmove', handleTouchMove, { passive: false });
            containerElement.addEventListener('touchend', handleTouchEnd);
            containerElement.addEventListener('touchcancel', handleTouchEnd);
        } catch (error) {
            if (!isDestroyed) {
                reportLayoutError(error);
            }
        } finally {
            if (!isDestroyed) {
                isLayoutUpdating = false;
            }
        }
    });

    onDestroy(() => {
        isDestroyed = true;
        resizeObserver?.disconnect();
        containerElement?.removeEventListener('touchstart', handleTouchStart);
        containerElement?.removeEventListener('touchmove', handleTouchMove);
        containerElement?.removeEventListener('touchend', handleTouchEnd);
        containerElement?.removeEventListener('touchcancel', handleTouchEnd);
        layoutWorker?.destroy();
        layoutWorker = null;
        void renderer?.destroy().catch((error) => {
            console.error('Failed to unload family tree photo assets', error);
        });
        renderer = null;
    });

    $effect(() => {
        const selectedId = treeViewState.selectedPersonId;
        renderer?.updateSelection(selectedId);
    });

    $effect(() => {
        const viewport = treeViewState.viewport;
        const newLOD = getLODLevel(viewport.zoom);

        // Check if LOD changed and needs recalculation
        if (newLOD !== currentLOD && renderer) {
            void recalculateLayout();
        } else {
            renderer?.updateViewport(viewport);
        }
    });

    function handleWheel(event: WheelEvent) {
        event.preventDefault();

        const zoomDelta = event.deltaY > 0 ? 0.9 : 1.1;
        const newZoom = treeViewState.viewport.zoom * zoomDelta;

        const rect = containerElement.getBoundingClientRect();
        const cursorX = event.clientX - rect.left;
        const cursorY = event.clientY - rect.top;

        treeViewState.zoom(newZoom, cursorX, cursorY);
    }

    function handlePointerDown(event: PointerEvent) {
        if (event.target === canvasElement) {
            isDragging = true;
            lastPointerX = event.clientX;
            lastPointerY = event.clientY;
            containerElement.setPointerCapture(event.pointerId);
        }
    }

    function handlePointerMove(event: PointerEvent) {
        if (!isDragging) return;

        const deltaX = event.clientX - lastPointerX;
        const deltaY = event.clientY - lastPointerY;

        treeViewState.pan(deltaX, deltaY);

        lastPointerX = event.clientX;
        lastPointerY = event.clientY;
    }

    function handlePointerUp(event: PointerEvent) {
        if (isDragging) {
            isDragging = false;
            containerElement.releasePointerCapture(event.pointerId);
        }
    }

    function handleCanvasClick(event: MouseEvent) {
        if (event.target === canvasElement) {
            treeViewState.selectPerson(null);
        }
    }

    function handleTouchStart(event: TouchEvent) {
        if (event.touches.length >= 2) {
            event.preventDefault();
        }
        const rect = containerElement.getBoundingClientRect();
        gestureHandler.handleTouchStart(event, treeViewState.viewport.zoom, rect);
    }

    function handleTouchMove(event: TouchEvent) {
        event.preventDefault();
        const rect = containerElement.getBoundingClientRect();
        gestureHandler.handleTouchMove(event, rect);
    }

    function handleTouchEnd(event: TouchEvent) {
        gestureHandler.handleTouchEnd(event, treeViewState.viewport.zoom);
    }

    function handleKeyDown(event: KeyboardEvent) {
        const selectedId = treeViewState.selectedPersonId;
        const selectedNode = treeViewState.selectedNode;

        switch (event.key) {
            case ' ':
                event.preventDefault();
                if (selectedNode?.foldGroups[0]) {
                    handleFoldToggle(selectedNode.foldGroups[0].id);
                }
                break;
            case 'e':
            case 'E':
                if (selectedNode) {
                    treeViewState.expandAllAtLayer(selectedNode.layer);
                    void recalculateLayout(true);
                }
                break;
            case 'c':
            case 'C':
                if (selectedNode) {
                    treeViewState.collapseAllAtLayer(selectedNode.layer);
                    void recalculateLayout(true);
                }
                break;
            case 'f':
            case 'F':
                if (selectedId) {
                    setFocusPerson(selectedId);
                }
                break;
        }
    }
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
    bind:this={containerElement}
    class="tree-canvas-container"
    aria-busy={isLayoutUpdating}
    onpointerdown={handlePointerDown}
    onpointermove={handlePointerMove}
    onpointerup={handlePointerUp}
    onpointercancel={handlePointerUp}
    onclick={handleCanvasClick}
    onkeydown={handleKeyDown}
    tabindex="0"
    role="application"
    aria-label="Family tree viewer"
>
    {#if isLayoutError}
        <div class="tree-error" role="alert">
            {t('treeLayoutFailed')}
        </div>
    {:else if isLayoutUpdating}
        <div class="tree-loading" role="status" aria-live="polite">
            <span class="tree-loading-spinner" aria-hidden="true"></span>
            <span>{t('updatingTree')}</span>
        </div>
    {/if}
    <canvas
        bind:this={canvasElement}
        onwheel={handleWheel}
    ></canvas>
</div>

<style>
    .tree-canvas-container {
        width: 100%;
        height: 100%;
        position: relative;
        overflow: hidden;
        touch-action: none;
        cursor: grab;
    }

    .tree-canvas-container:active {
        cursor: grabbing;
    }

    .tree-canvas-container:focus {
        outline: 2px solid #4a90d9;
        outline-offset: -2px;
    }

    canvas {
        display: block;
        width: 100%;
        height: 100%;
    }

    .tree-loading {
        position: absolute;
        z-index: 1;
        top: 16px;
        left: 50%;
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 8px 12px;
        border-radius: 999px;
        background: rgb(255 255 255 / 92%);
        box-shadow: 0 2px 8px rgb(0 0 0 / 16%);
        color: #333;
        font-size: 0.875rem;
        transform: translateX(-50%);
    }

    .tree-loading-spinner {
        width: 14px;
        height: 14px;
        border: 2px solid #d1d5db;
        border-top-color: #4a90d9;
        border-radius: 50%;
        animation: tree-loading-spin 0.8s linear infinite;
    }

    .tree-error {
        position: absolute;
        z-index: 1;
        top: 16px;
        left: 50%;
        padding: 8px 12px;
        border-radius: 8px;
        background: #fff;
        box-shadow: 0 2px 8px rgb(0 0 0 / 16%);
        color: #b42318;
        font-size: 0.875rem;
        transform: translateX(-50%);
    }

    @keyframes tree-loading-spin {
        to {
            transform: rotate(360deg);
        }
    }
</style>
