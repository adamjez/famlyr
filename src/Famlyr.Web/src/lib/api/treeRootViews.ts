import type { TreeRootViewModel } from '$lib/types/api';
import { api } from './client';

export interface CreateTreeRootViewRequest {
    rootPersonId: string;
    name: string;
}

export interface UpdateTreeRootViewRequest {
    name: string;
}

function rootViewsEndpoint(treeId: string): string {
    return `/api/trees/${treeId}/root-views`;
}

export async function getTreeRootViews(treeId: string): Promise<TreeRootViewModel[]> {
    return api.get<TreeRootViewModel[]>(rootViewsEndpoint(treeId));
}

export async function createTreeRootView(
    treeId: string,
    request: CreateTreeRootViewRequest
): Promise<TreeRootViewModel> {
    return api.post<TreeRootViewModel>(rootViewsEndpoint(treeId), request);
}

export async function updateTreeRootView(
    treeId: string,
    rootViewId: string,
    request: UpdateTreeRootViewRequest
): Promise<TreeRootViewModel> {
    return api.put<TreeRootViewModel>(`${rootViewsEndpoint(treeId)}/${rootViewId}`, request);
}

export async function deleteTreeRootView(treeId: string, rootViewId: string): Promise<void> {
    return api.delete(`${rootViewsEndpoint(treeId)}/${rootViewId}`);
}
