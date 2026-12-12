import type { FamilyTreeModel } from '$lib/types/api';
import {
    calculateLayout,
    createTreeGraphIndex,
    createTreeOverviewLayout,
    getDescendantIds,
    getFamilyFoldGroupIds,
    type TreeGraphIndex
} from './layoutEngine';
import type {
    LayoutRequestOptions,
    TreeLayoutWorkerRequest,
    TreeLayoutWorkerResponse
} from './treeLayoutWorkerProtocol';

interface WorkerScope {
    addEventListener(
        type: 'message',
        listener: (event: MessageEvent<TreeLayoutWorkerRequest>) => void
    ): void;
    postMessage(message: TreeLayoutWorkerResponse): void;
}

const workerScope = self as unknown as WorkerScope;
let tree: FamilyTreeModel | null = null;
let graphIndex: TreeGraphIndex | null = null;
let allFamilyFoldGroupIds: string[] = [];

function calculateTreeLayout(options: LayoutRequestOptions) {
    if (!tree || !graphIndex) {
        throw new Error('Tree layout worker has not been initialized');
    }

    const layout = calculateLayout(tree, options.focusPersonId, {
        descendantsOnly: options.descendantsOnly,
        expandedFamilyIds: new Set(options.expandedFamilyIds),
        lod: options.lod,
        graphIndex
    });

    return options.compactOverview ? createTreeOverviewLayout(layout) : layout;
}

function handleMessage(event: MessageEvent<TreeLayoutWorkerRequest>) {
    const request = event.data;

    try {
        switch (request.type) {
            case 'initialize': {
                tree = request.tree;
                graphIndex = createTreeGraphIndex(tree);
                allFamilyFoldGroupIds = getFamilyFoldGroupIds(tree, graphIndex);
                const initialExpandedFamilyIds = request.focusPersonId
                    ? []
                    : allFamilyFoldGroupIds;
                const layout = calculateTreeLayout({
                    focusPersonId: request.focusPersonId,
                    descendantsOnly: request.descendantsOnly,
                    expandedFamilyIds: initialExpandedFamilyIds,
                    lod: request.lod,
                    compactOverview: request.compactOverview
                });

                workerScope.postMessage({
                    requestId: request.requestId,
                    result: {
                        type: 'initialized',
                        layout,
                        allFamilyFoldGroupIds,
                        initialExpandedFamilyIds
                    }
                });
                break;
            }
            case 'layout': {
                workerScope.postMessage({
                    requestId: request.requestId,
                    result: {
                        type: 'layout',
                        layout: calculateTreeLayout(request.options)
                    }
                });
                break;
            }
            case 'root-family-fold-group-ids': {
                if (!tree || !graphIndex) {
                    throw new Error('Tree layout worker has not been initialized');
                }

                const descendants = new Set(getDescendantIds(request.focusPersonId, graphIndex));
                workerScope.postMessage({
                    requestId: request.requestId,
                    result: {
                        type: 'root-family-fold-group-ids',
                        familyFoldGroupIds: getFamilyFoldGroupIds(tree, graphIndex, descendants)
                    }
                });
                break;
            }
        }
    } catch (error) {
        workerScope.postMessage({
            requestId: request.requestId,
            error: error instanceof Error ? error.message : String(error)
        });
    }
}

workerScope.addEventListener('message', handleMessage);
