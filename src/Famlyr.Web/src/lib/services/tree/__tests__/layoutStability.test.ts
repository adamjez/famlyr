import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    calculateLayout,
    createTreeGraphIndex,
    createTreeOverviewLayout,
    stabilizeLayout
} from '../layoutEngine';
import type { FamilyTreeModel } from '$lib/types/api';
import type { TreeNode } from '$lib/types/tree';
import { person, parentRel, tree } from './treeBuilder';
import { countFamilyCrossings, renderSvg } from './layoutSnapshot';

const PERSON_COUNT = 10_000;

function createLargeTree(): FamilyTreeModel {
    const persons = Array.from({ length: PERSON_COUNT }, (_, index) =>
        person({ id: `person-${index}`, firstName: `Person ${index}` })
    );
    const relationships = Array.from({ length: PERSON_COUNT - 1 }, (_, index) =>
        parentRel(`person-${index + 1}`, `person-${Math.floor(index / 4)}`)
    );

    return tree(persons, relationships);
}

function expandedGroupsThroughDepth(maxDepth: number): Set<string> {
    const expanded = new Set<string>();
    let parentsAtDepth = [0];

    for (let depth = 0; depth <= maxDepth; depth++) {
        const nextDepth: number[] = [];
        for (const parentIndex of parentsAtDepth) {
            expanded.add(`family-single-person-${parentIndex}`);
            for (let child = 1; child <= 4; child++) {
                const childIndex = parentIndex * 4 + child;
                if (childIndex < PERSON_COUNT) nextDepth.push(childIndex);
            }
        }
        parentsAtDepth = nextDepth;
    }

    return expanded;
}

function visibleNodes(layout: ReturnType<typeof calculateLayout>) {
    return Array.from(layout.nodes.values()).filter(node => node.isVisible);
}

function expectExistingPositionsPreserved(
    previousLayout: ReturnType<typeof calculateLayout>,
    nextLayout: ReturnType<typeof calculateLayout>
) {
    for (const previousNode of visibleNodes(previousLayout)) {
        const nextNode = nextLayout.nodes.get(previousNode.id);
        if (nextNode?.isVisible) {
            expect(nextNode.position).toEqual(previousNode.position);
        }
    }
}

function expectNoOverlaps(layout: ReturnType<typeof calculateLayout>, context = '') {
    const byLayer = new Map<number, TreeNode[]>();
    for (const node of visibleNodes(layout)) {
        const layer = byLayer.get(node.layer) ?? [];
        layer.push(node);
        byLayer.set(node.layer, layer);
    }

    for (const nodes of byLayer.values()) {
        const ordered = [...nodes].sort((a, b) => a.position.x - b.position.x);
        for (let index = 1; index < ordered.length; index++) {
            expect(
                ordered[index].position.x,
                `${context}: ${ordered[index - 1].id} overlaps ${ordered[index].id}`
            ).toBeGreaterThanOrEqual(
                ordered[index - 1].position.x + ordered[index - 1].width
            );
        }
    }
}

function childCenter(layout: ReturnType<typeof calculateLayout>, parentId: string): number {
    const children = visibleNodes(layout).filter(node => node.parentIds.includes(parentId));
    return children.reduce((sum, node) => sum + node.position.x + node.width / 2, 0) / children.length;
}

describe('layout stability during folding', () => {
    it('avoids overlaps after each sequential branch expansion in a 10,000-person tree', () => {
        const familyTree = createLargeTree();
        const graphIndex = createTreeGraphIndex(familyTree);
        const expandedFamilyIds = expandedGroupsThroughDepth(1);
        const createOverview = () => createTreeOverviewLayout(
            calculateLayout(familyTree, null, {
                expandedFamilyIds,
                graphIndex,
                lod: 1
            })
        );

        let layout = createOverview();
        for (let parentIndex = 5; parentIndex <= 20; parentIndex++) {
            expandedFamilyIds.add(`family-single-person-${parentIndex}`);
            layout = stabilizeLayout(layout, createOverview());
            expectNoOverlaps(layout, `after expanding ${parentIndex}`);
        }
    });

    it('keeps visible people in place while expanding and collapsing branches in a 10,000-person tree', () => {
        const familyTree = createLargeTree();
        const graphIndex = createTreeGraphIndex(familyTree);
        const beforeExpanded = expandedGroupsThroughDepth(2);
        const afterExpanded = expandedGroupsThroughDepth(3);
        const createOverview = (expandedFamilyIds: Set<string>) => createTreeOverviewLayout(
            calculateLayout(familyTree, null, {
                expandedFamilyIds,
                graphIndex,
                lod: 1
            })
        );

        const before = createOverview(beforeExpanded);
        const expanded = stabilizeLayout(
            before,
            createOverview(afterExpanded)
        );

        expect(visibleNodes(expanded)).toHaveLength(341);
        for (const previousNode of visibleNodes(before)) {
            expect(expanded.nodes.get(previousNode.id)?.isVisible).toBe(true);
        }
        expectExistingPositionsPreserved(before, expanded);
        expectNoOverlaps(expanded);

        const collapsed = stabilizeLayout(
            expanded,
            createOverview(beforeExpanded)
        );
        expectExistingPositionsPreserved(expanded, collapsed);
        expectNoOverlaps(collapsed);

        const detailBeforeExpanded = new Set([
            'family-single-person-0',
            'family-single-person-1'
        ]);
        const detailAfterExpanded = new Set([
            ...detailBeforeExpanded,
            'family-single-person-2'
        ]);
        const detailBefore = calculateLayout(familyTree, null, {
            expandedFamilyIds: detailBeforeExpanded,
            graphIndex
        });
        const detailAfter = stabilizeLayout(
            detailBefore,
            calculateLayout(familyTree, null, {
                expandedFamilyIds: detailAfterExpanded,
                graphIndex
            })
        );
        for (const id of ['person-0', 'person-1', 'person-2', 'person-3', 'person-4']) {
            expect(detailAfter.nodes.get(id)?.position).toEqual(detailBefore.nodes.get(id)?.position);
        }
        expect(detailAfter.nodes.get('person-5')?.position.x).not.toBe(
            detailBefore.nodes.get('person-5')?.position.x
        );
        expect(childCenter(detailAfter, 'person-2')).toBeLessThan(childCenter(detailAfter, 'person-1'));
        expectNoOverlaps(detailAfter);
        expect(countFamilyCrossings(detailAfter)).toBe(0);

        const previewDirectory = join(process.cwd(), 'layout-preview');
        mkdirSync(previewDirectory, { recursive: true });
        const viewBox = [
            Math.min(detailBefore.bounds.minX, detailAfter.bounds.minX),
            Math.min(detailBefore.bounds.minY, detailAfter.bounds.minY),
            Math.max(detailBefore.bounds.maxX, detailAfter.bounds.maxX)
                - Math.min(detailBefore.bounds.minX, detailAfter.bounds.minX),
            Math.max(detailBefore.bounds.maxY, detailAfter.bounds.maxY)
                - Math.min(detailBefore.bounds.minY, detailAfter.bounds.minY)
        ].join(' ');
        const renderComparableSvg = (layout: typeof detailBefore, title: string) =>
            renderSvg(layout, title).replace(/viewBox="[^"]+"/, `viewBox="${viewBox}"`);
        writeFileSync(
            join(previewDirectory, '10k-layout-before.svg'),
            renderComparableSvg(detailBefore, '10,000-person tree before expansion')
        );
        writeFileSync(
            join(previewDirectory, '10k-layout-after.svg'),
            renderComparableSvg(detailAfter, '10,000-person tree after expansion')
        );
        writeFileSync(
            join(previewDirectory, '10k-layout-comparison.html'),
            '<!doctype html><html lang="en"><meta charset="utf-8"><title>10k tree layout stability</title>' +
            '<style>body{font:16px system-ui;margin:24px;color:#172033}main{display:grid;grid-template-columns:1fr 1fr;gap:24px}img{width:100%;height:70vh;object-fit:contain;border:1px solid #d0d7de}</style>' +
            '<h1>10,000-person tree</h1><main><section><h2>Before: 9 visible persons</h2><img src="10k-layout-before.svg" alt="Tree before expanding a sibling branch"></section>' +
            '<section><h2>After: 13 visible persons</h2><img src="10k-layout-after.svg" alt="Tree after expanding a sibling branch"></section></main></html>'
        );
    });
});
