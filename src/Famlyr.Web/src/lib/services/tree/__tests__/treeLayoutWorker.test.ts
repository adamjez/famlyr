import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FamilyTreeModel } from '$lib/types/api';
import type { TreeLayout } from '$lib/types/tree';
import type { TreeLayoutWorkerRequest, TreeLayoutWorkerResponse } from '../treeLayoutWorkerProtocol';
import { TreeLayoutWorker } from '../treeLayoutWorker';

class MockWorker {
    static instance: MockWorker;

    onmessage: ((event: MessageEvent<TreeLayoutWorkerResponse>) => void) | null = null;
    onerror: ((event: ErrorEvent) => void) | null = null;
    onmessageerror: ((event: MessageEvent) => void) | null = null;
    messages: TreeLayoutWorkerRequest[] = [];
    terminated = false;

    constructor() {
        MockWorker.instance = this;
    }

    postMessage(message: TreeLayoutWorkerRequest) {
        this.messages.push(message);
    }

    terminate() {
        this.terminated = true;
    }

    respond(response: TreeLayoutWorkerResponse) {
        this.onmessage?.({ data: response } as MessageEvent<TreeLayoutWorkerResponse>);
    }
}

const tree: FamilyTreeModel = {
    id: 'tree',
    name: 'Tree',
    description: null,
    ownerId: 'owner',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    persons: [],
    relationships: []
};

const layout: TreeLayout = {
    nodes: new Map(),
    bounds: { minX: 0, maxX: 0, minY: 0, maxY: 0, width: 0, height: 0 },
    layers: new Map(),
    connections: [],
    familyNodes: new Map()
};

describe('TreeLayoutWorker', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('resolves initialization from the matching worker response', async () => {
        vi.stubGlobal('Worker', MockWorker);
        const worker = new TreeLayoutWorker();
        const result = worker.initialize(tree, null, false, 1, false);
        const request = MockWorker.instance.messages[0];

        expect(request.type).toBe('initialize');
        MockWorker.instance.respond({
            requestId: request.requestId,
            result: {
                type: 'initialized',
                layout,
                allFamilyFoldGroupIds: ['family-1'],
                initialExpandedFamilyIds: ['family-1']
            }
        });

        await expect(result).resolves.toMatchObject({
            layout,
            allFamilyFoldGroupIds: ['family-1']
        });
        worker.destroy();
    });

    it('rejects pending requests when the worker fails', async () => {
        vi.stubGlobal('Worker', MockWorker);
        const worker = new TreeLayoutWorker();
        const result = worker.initialize(tree, null, false, 1, false);

        MockWorker.instance.onerror?.({
            message: 'worker crashed',
            preventDefault() {}
        } as ErrorEvent);

        await expect(result).rejects.toThrow('worker crashed');
        await expect(worker.calculate({
            focusPersonId: null,
            descendantsOnly: false,
            expandedFamilyIds: [],
            lod: 1,
            compactOverview: false
        })).rejects.toThrow('worker crashed');
    });

    it('rejects pending requests when terminated', async () => {
        vi.stubGlobal('Worker', MockWorker);
        const worker = new TreeLayoutWorker();
        const result = worker.initialize(tree, null, false, 1, false);

        worker.destroy();

        expect(MockWorker.instance.terminated).toBe(true);
        await expect(result).rejects.toThrow('Tree layout worker was terminated');
    });
});
