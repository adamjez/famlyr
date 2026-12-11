import { describe, expect, it } from 'vitest';
import { treeViewState } from '$lib/stores/treeView.svelte';

describe('tree view zoom limits', () => {
    it('allows zooming out after fitting a large tree to the screen', () => {
        treeViewState.setViewport({ width: 1000, height: 800, zoom: 1 });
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
        treeViewState.fitToScreen();
        const fitZoom = treeViewState.viewport.zoom;

        treeViewState.zoom(fitZoom / 1.2);

        expect(treeViewState.viewport.zoom).toBeLessThan(fitZoom);
    });
});
