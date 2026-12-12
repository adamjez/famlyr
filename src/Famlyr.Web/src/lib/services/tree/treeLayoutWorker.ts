import type { FamilyTreeModel } from '$lib/types/api';
import type { LODLevel, TreeLayout } from '$lib/types/tree';
import type {
    LayoutRequestOptions,
    TreeLayoutWorkerRequest,
    TreeLayoutWorkerRequestPayload,
    TreeLayoutWorkerResult,
    TreeLayoutWorkerResponse
} from './treeLayoutWorkerProtocol';

interface PendingRequest {
    resolve: (result: TreeLayoutWorkerResult) => void;
    reject: (error: Error) => void;
}

export class TreeLayoutWorker {
    private readonly worker: Worker;
    private readonly pendingRequests = new Map<number, PendingRequest>();
    private nextRequestId = 0;
    private failure: Error | null = null;

    constructor() {
        this.worker = new Worker(new URL('./treeLayout.worker.ts', import.meta.url), {
            type: 'module'
        });
        this.worker.onmessage = event => this.handleMessage(event);
        this.worker.onerror = event => {
            event.preventDefault();
            this.fail(new Error(event.message || 'Tree layout worker failed'));
        };
        this.worker.onmessageerror = () => {
            this.fail(new Error('Could not read the tree layout worker response'));
        };
    }

    async initialize(
        tree: FamilyTreeModel,
        focusPersonId: string | null,
        descendantsOnly: boolean,
        lod: LODLevel,
        compactOverview: boolean
    ): Promise<Extract<TreeLayoutWorkerResult, { type: 'initialized' }>> {
        const result = await this.request({
            type: 'initialize',
            tree,
            focusPersonId,
            descendantsOnly,
            lod,
            compactOverview
        });
        if (result.type !== 'initialized') {
            throw new Error('Unexpected response while initializing the tree layout worker');
        }
        return result;
    }

    async calculate(options: LayoutRequestOptions): Promise<TreeLayout> {
        const result = await this.request({ type: 'layout', options });
        if (result.type !== 'layout') {
            throw new Error('Unexpected response while calculating the tree layout');
        }
        return result.layout;
    }

    async getRootFamilyFoldGroupIds(
        focusPersonId: string
    ): Promise<string[]> {
        const result = await this.request({
            type: 'root-family-fold-group-ids',
            focusPersonId
        });
        if (result.type !== 'root-family-fold-group-ids') {
            throw new Error('Unexpected response while loading the root family view');
        }
        return result.familyFoldGroupIds;
    }

    destroy(): void {
        this.worker.terminate();
        this.fail(new Error('Tree layout worker was terminated'));
    }

    private request(payload: TreeLayoutWorkerRequestPayload): Promise<TreeLayoutWorkerResult> {
        if (this.failure) {
            return Promise.reject(this.failure);
        }

        const requestId = ++this.nextRequestId;
        return new Promise((resolve, reject) => {
            this.pendingRequests.set(requestId, { resolve, reject });
            try {
                const request: TreeLayoutWorkerRequest = { requestId, ...payload };
                this.worker.postMessage(request);
            } catch (error) {
                this.pendingRequests.delete(requestId);
                reject(error instanceof Error ? error : new Error(String(error)));
            }
        });
    }

    private handleMessage(event: MessageEvent<TreeLayoutWorkerResponse>): void {
        const { requestId } = event.data;
        const pending = this.pendingRequests.get(requestId);
        if (!pending) return;
        this.pendingRequests.delete(requestId);

        if ('error' in event.data) {
            pending.reject(new Error(event.data.error));
        } else {
            pending.resolve(event.data.result);
        }
    }

    private fail(error: Error): void {
        this.failure = error;
        for (const pending of this.pendingRequests.values()) {
            pending.reject(error);
        }
        this.pendingRequests.clear();
    }
}
