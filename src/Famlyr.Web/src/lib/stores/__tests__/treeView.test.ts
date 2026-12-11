import { describe, expect, it } from 'vitest';
import { treeViewState } from '$lib/stores/treeView.svelte';

describe('tree view zoom limits', () => {
    function setWideTree() {
        treeViewState.setLayout({
            nodes: new Map(),
            bounds: {
                minX: 0,
                maxX: 20_000,
                minY: 0,
                maxY: 1000,
                width: 20_000,
                height: 1000
            },
            layers: new Map(),
            connections: [],
            familyNodes: new Map()
        });
    }

    it('allows zooming out after fitting a large tree to the screen', () => {
        treeViewState.setViewport({ width: 1000, height: 800, zoom: 1 });
        setWideTree();
        treeViewState.fitToScreen();
        const fitZoom = treeViewState.viewport.zoom;

        treeViewState.zoom(fitZoom / 1.2);

        expect(treeViewState.viewport.zoom).toBeLessThan(fitZoom);
    });

    it('recalculates the initial fit when the canvas finishes resizing', () => {
        setWideTree();
        treeViewState.setViewport({ width: 500, height: 400 });
        treeViewState.fitToScreen();
        treeViewState.resizeViewport(500, 400);
        const initialZoom = treeViewState.viewport.zoom;

        treeViewState.resizeViewport(1000, 800);

        expect(treeViewState.viewport.zoom).toBeGreaterThan(initialZoom);
    });

    it('preserves the user zoom when the canvas resizes', () => {
        setWideTree();
        treeViewState.setViewport({ width: 1000, height: 800 });
        treeViewState.fitToScreen();
        treeViewState.resizeViewport(1000, 800);
        const userZoom = treeViewState.viewport.zoom / 2;
        treeViewState.zoom(userZoom);

        treeViewState.resizeViewport(500, 400);

        expect(treeViewState.viewport.zoom).toBe(userZoom);
    });

    it('recalculates the zoom when the layout changes before user interaction', () => {
        setWideTree();
        treeViewState.setViewport({ width: 1000, height: 800 });
        treeViewState.fitToScreen();
        const zoomForWideLayout = treeViewState.viewport.zoom;

        treeViewState.setLayout({
            nodes: new Map(),
            bounds: {
                minX: 0,
                maxX: 5000,
                minY: 0,
                maxY: 1000,
                width: 5000,
                height: 1000
            },
            layers: new Map(),
            connections: [],
            familyNodes: new Map()
        });
        treeViewState.fitToScreen();

        expect(treeViewState.viewport.zoom).toBeGreaterThan(zoomForWideLayout);
        const fittedZoom = treeViewState.viewport.zoom;
        treeViewState.zoom(fittedZoom / 1.2);
        expect(treeViewState.viewport.zoom).toBeLessThan(fittedZoom);
    });
});
