import type { FamilyTreeModel } from '$lib/types/api';
import type { LODLevel, TreeLayout } from '$lib/types/tree';

export interface LayoutRequestOptions {
    focusPersonId: string | null;
    descendantsOnly: boolean;
    expandedFamilyIds: string[];
    lod: LODLevel;
    compactOverview: boolean;
}

export type TreeLayoutWorkerRequestPayload =
    | {
        type: 'initialize';
        tree: FamilyTreeModel;
        focusPersonId: string | null;
        descendantsOnly: boolean;
        lod: LODLevel;
        compactOverview: boolean;
    }
    | {
        type: 'layout';
        options: LayoutRequestOptions;
    }
    | {
        type: 'root-family-fold-group-ids';
        focusPersonId: string;
    };

export type TreeLayoutWorkerRequest = TreeLayoutWorkerRequestPayload & {
    requestId: number;
};

export type TreeLayoutWorkerResult =
    | {
        type: 'initialized';
        layout: TreeLayout;
        allFamilyFoldGroupIds: string[];
        initialExpandedFamilyIds: string[];
    }
    | {
        type: 'layout';
        layout: TreeLayout;
    }
    | {
        type: 'root-family-fold-group-ids';
        familyFoldGroupIds: string[];
    };

export type TreeLayoutWorkerResponse =
    | {
        requestId: number;
        result: TreeLayoutWorkerResult;
    }
    | {
        requestId: number;
        error: string;
    };
