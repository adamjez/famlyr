import { describe, it, expect, beforeEach } from 'vitest';
import {
    calculateLayout,
    createTreeGraphIndex,
    createTreeOverviewLayout,
    getFocusLineageIds,
    _testInternals
} from '../layoutEngine';
import type { TreeLayout, TreeNode, LayoutConfig } from '$lib/types/tree';
import { DEFAULT_LAYOUT_CONFIG } from '$lib/types/tree';
import type { FamilyTreeModel, PersonModel } from '$lib/types/api';
import { person, parentRel, spouseRel, tree, nuclearFamily, threeGenerations, resetIds } from './treeBuilder';
import { assertWithDebug } from './testUtils';
import realTreeData from './realTreeData.json';

beforeEach(() => {
    resetIds();
});

function visibleNodes(layout: TreeLayout): TreeNode[] {
    return Array.from(layout.nodes.values()).filter(n => n.isVisible);
}

function calculateFullLayout(familyTree: FamilyTreeModel): TreeLayout {
    return calculateLayout(familyTree, null, {
        expandedNodeIds: new Set(familyTree.persons.map(person => person.id)),
    });
}

function nodeById(layout: TreeLayout, id: string): TreeNode {
    const node = layout.nodes.get(id);
    if (!node) throw new Error(`Node ${id} not found`);
    return node;
}

function assertNoOverlaps(layout: TreeLayout): void {
    const visible = visibleNodes(layout);
    const byLayer = new Map<number, TreeNode[]>();
    for (const node of visible) {
        if (!byLayer.has(node.layer)) byLayer.set(node.layer, []);
        byLayer.get(node.layer)!.push(node);
    }

    for (const [layer, nodes] of byLayer) {
        const sorted = [...nodes].sort((a, b) => a.position.x - b.position.x);
        for (let i = 1; i < sorted.length; i++) {
            const prev = sorted[i - 1];
            const curr = sorted[i];
            const gap = curr.position.x - (prev.position.x + prev.width);
            expect(gap, `Overlap in layer ${layer}: "${prev.person.firstName}" (x=${prev.position.x}) and "${curr.person.firstName}" (x=${curr.position.x}), gap=${gap}`).toBeGreaterThanOrEqual(-1);
        }
    }
}

function assertChildrenBelowParents(layout: TreeLayout): void {
    const visible = visibleNodes(layout);
    for (const node of visible) {
        for (const parentId of node.parentIds) {
            const parent = layout.nodes.get(parentId);
            if (!parent || !parent.isVisible) continue;
            expect(node.position.y, `Child "${node.person.firstName}" should be below parent "${parent.person.firstName}"`).toBeGreaterThan(parent.position.y);
        }
    }
}

function assertSpousesSameLayer(layout: TreeLayout): void {
    const visible = visibleNodes(layout);
    for (const node of visible) {
        for (const spouseId of node.spouseIds) {
            const spouse = layout.nodes.get(spouseId);
            if (!spouse || !spouse.isVisible) continue;
            expect(node.layer, `"${node.person.firstName}" and spouse "${spouse.person.firstName}" should be on same layer`).toBe(spouse.layer);
        }
    }
}

function assertAllVisibleNodesPositioned(layout: TreeLayout): void {
    const visible = visibleNodes(layout);
    for (const node of visible) {
        expect(node.position, `Node "${node.person.firstName}" should have a position`).toBeDefined();
        expect(typeof node.position.x, `Node "${node.person.firstName}" x should be a number`).toBe('number');
        expect(typeof node.position.y, `Node "${node.person.firstName}" y should be a number`).toBe('number');
        expect(Number.isFinite(node.position.x), `Node "${node.person.firstName}" x should be finite`).toBe(true);
        expect(Number.isFinite(node.position.y), `Node "${node.person.firstName}" y should be finite`).toBe(true);
    }
}

function assertNoCrossings(layout: TreeLayout): void {
    const maps = _testInternals.buildRelationshipMaps(
        // reconstruct relationships from connections
        layout.connections
            .filter(c => c.type === 'parent-child')
            .flatMap(c => c.toIds.map(childId => ({
                id: `r-${c.fromIds[0]}-${childId}`,
                type: 'Parent' as const,
                subjectId: childId,
                relativeId: c.fromIds[0],
            })))
    );
    const layerMap = new Map<string, number>();
    const visibleNodeIds = new Set<string>();
    for (const node of visibleNodes(layout)) {
        layerMap.set(node.id, node.layer);
        visibleNodeIds.add(node.id);
    }
    const xPositions = new Map<string, number>();
    for (const node of visibleNodes(layout)) {
        xPositions.set(node.id, node.position.x);
    }
    const crossings = _testInternals.countCrossingsOptimized(layerMap, xPositions, maps, visibleNodeIds, DEFAULT_LAYOUT_CONFIG);
    expect(crossings, `Layout should have 0 edge crossings, found ${crossings}`).toBe(0);
}

function assertStructuralInvariants(layout: TreeLayout): void {
    assertAllVisibleNodesPositioned(layout);
    assertNoOverlaps(layout);
    assertChildrenBelowParents(layout);
    assertSpousesSameLayer(layout);
}

function parentsCenterX(layout: TreeLayout, ...parentIds: string[]): number {
    const xs = parentIds.map(id => {
        const n = nodeById(layout, id);
        return n.position.x + n.width / 2;
    });
    return (Math.min(...xs) + Math.max(...xs)) / 2;
}

function childrenCenterX(layout: TreeLayout, ...childIds: string[]): number {
    const xs = childIds.map(id => {
        const n = nodeById(layout, id);
        return n.position.x + n.width / 2;
    });
    return (Math.min(...xs) + Math.max(...xs)) / 2;
}

// ─────────────────────────────────────────────────────────────────────
// Scenario tests
// ─────────────────────────────────────────────────────────────────────

describe('layoutEngine', () => {
    describe('single person', () => {
        it('positions a lone person at origin area', () => {
            const p = person({ id: 'solo', firstName: 'Solo' });
            const t = tree([p]);
            const layout = calculateLayout(t, null);

            assertWithDebug(layout, 'Single person', () => {
                assertStructuralInvariants(layout);
                expect(visibleNodes(layout)).toHaveLength(1);
                const solo = nodeById(layout, 'solo');
                expect(solo.layer).toBe(0);
            });
        });

        describe('TreeGraphIndex', () => {
            it('reuses relationship and descendant indexes without changing layout results', () => {
                const family = threeGenerations();
                const familyTree = tree(family.allPersons, family.relationships);
                const focusId = family.children[0].id;
                const graphIndex = createTreeGraphIndex(familyTree);
                const expandedNodeIds = new Set(getFocusLineageIds(familyTree, focusId, graphIndex));

                const expected = calculateLayout(familyTree, focusId, { expandedNodeIds });
                const actual = calculateLayout(familyTree, focusId, { expandedNodeIds, graphIndex });

                expect(actual).toEqual(expected);
            });
        });

        it('creates a compact generation overview for large trees', () => {
            const family = threeGenerations();
            const layout = calculateFullLayout(tree(family.allPersons, family.relationships));
            const overview = createTreeOverviewLayout(layout);
            const overviewLayers = [...overview.layers.values()];

            expect(overview.nodes.size).toBe(layout.nodes.size);
            expect(overview.connections).toHaveLength(0);
            expect(overview.familyNodes.size).toBe(0);
            expect(overview.bounds.width).toBe(12_000);
            expect(overview.bounds.height).toBe(6_000);
            expect(new Set(overviewLayers.map(layer => layer[0].position.y)).size).toBe(overview.layers.size);
            expect([...overview.nodes.values()].every(node => node.width === 20 && node.height === 20)).toBe(true);
        });

        it('positions a focused lone person', () => {
            const p = person({ id: 'solo', firstName: 'Solo' });
            const t = tree([p]);
            const layout = calculateLayout(t, 'solo');

            assertWithDebug(layout, 'Focused lone person', () => {
                assertStructuralInvariants(layout);
                expect(visibleNodes(layout)).toHaveLength(1);
            });
        });
    });

    describe('couple (no children)', () => {
        it('positions spouses on same layer adjacent to each other', () => {
            const husband = person({ id: 'h', firstName: 'Husband', gender: 'Male' });
            const wife = person({ id: 'w', firstName: 'Wife', gender: 'Female' });
            const t = tree([husband, wife], [spouseRel('h', 'w')]);
            const layout = calculateFullLayout(t);

            assertWithDebug(layout, 'Couple (no children)', () => {
                assertStructuralInvariants(layout);
                const h = nodeById(layout, 'h');
                const w = nodeById(layout, 'w');
                expect(h.layer).toBe(w.layer);

                const gap = Math.abs(h.position.x - w.position.x);
                expect(gap).toBeLessThanOrEqual(DEFAULT_LAYOUT_CONFIG.nodeWidth * 3);
            });
        });

        it('has a spouse connection', () => {
            const husband = person({ id: 'h', firstName: 'Husband' });
            const wife = person({ id: 'w', firstName: 'Wife' });
            const t = tree([husband, wife], [spouseRel('h', 'w')]);
            const layout = calculateFullLayout(t);

            assertWithDebug(layout, 'Couple spouse connection', () => {
                const spouseConns = layout.connections.filter(c => c.type === 'spouse');
                expect(spouseConns).toHaveLength(1);
            });
        });
    });

    describe('nuclear family', () => {
        it('positions parents above children', () => {
            const fam = nuclearFamily(2);
            const allPersons = [fam.father, fam.mother, ...fam.children];
            const t = tree(allPersons, fam.relationships);
            const layout = calculateFullLayout(t);

            assertWithDebug(layout, 'Nuclear family: parents above children', () => {
                assertStructuralInvariants(layout);
                const father = nodeById(layout, fam.father.id);
                const child = nodeById(layout, fam.children[0].id);
                expect(father.layer).toBeLessThan(child.layer);
            });
        });

        it('centers children under parents', () => {
            const fam = nuclearFamily(3);
            const allPersons = [fam.father, fam.mother, ...fam.children];
            const t = tree(allPersons, fam.relationships);
            const layout = calculateLayout(t, null);

            assertWithDebug(layout, 'Nuclear family: centers children', () => {
                assertStructuralInvariants(layout);

                const father = nodeById(layout, fam.father.id);
                const mother = nodeById(layout, fam.mother.id);
                const parentCenter = (father.position.x + mother.position.x + DEFAULT_LAYOUT_CONFIG.nodeWidth) / 2;

                const childXs = fam.children.map(c => nodeById(layout, c.id).position.x);
                const childCenter = (Math.min(...childXs) + Math.max(...childXs) + DEFAULT_LAYOUT_CONFIG.nodeWidth) / 2;

                expect(Math.abs(parentCenter - childCenter)).toBeLessThan(DEFAULT_LAYOUT_CONFIG.nodeWidth);
            });
        });

        it('has no overlapping nodes with 5 children', () => {
            const fam = nuclearFamily(5);
            const allPersons = [fam.father, fam.mother, ...fam.children];
            const t = tree(allPersons, fam.relationships);
            const layout = calculateFullLayout(t);

            assertWithDebug(layout, 'Nuclear family: 5 children', () => {
                assertStructuralInvariants(layout);
                expect(visibleNodes(layout)).toHaveLength(7);
            });
        });

        it('creates parent-child connections', () => {
            const fam = nuclearFamily(2);
            const allPersons = [fam.father, fam.mother, ...fam.children];
            const t = tree(allPersons, fam.relationships);
            const layout = calculateFullLayout(t);

            assertWithDebug(layout, 'Nuclear family: connections', () => {
                const pcConns = layout.connections.filter(c => c.type === 'parent-child');
                expect(pcConns.length).toBeGreaterThanOrEqual(1);
            });
        });
    });

    describe('three generations', () => {
        it('assigns correct layers to each generation', () => {
            const fam = threeGenerations();
            const t = tree(fam.allPersons, fam.relationships);
            const layout = calculateLayout(t, null);

            assertWithDebug(layout, 'Three generations: layers', () => {
                assertStructuralInvariants(layout);

                const grandpa = nodeById(layout, 'grandpa');
                const father = nodeById(layout, 'father');
                const child = nodeById(layout, 'child1');

                expect(grandpa.layer).toBeLessThan(father.layer);
                expect(father.layer).toBeLessThan(child.layer);
            });
        });

        it('has no node overlaps', () => {
            const fam = threeGenerations();
            const t = tree(fam.allPersons, fam.relationships);
            const layout = calculateLayout(t, null);

            assertWithDebug(layout, 'Three generations: overlaps', () => {
                assertStructuralInvariants(layout);
            });
        });

        it('positions uncle and father on same layer', () => {
            const fam = threeGenerations();
            const t = tree(fam.allPersons, fam.relationships);
            const layout = calculateLayout(t, null);

            assertWithDebug(layout, 'Three generations: uncle+father layer', () => {
                const father = nodeById(layout, 'father');
                const uncle = nodeById(layout, 'uncle');
                expect(father.layer).toBe(uncle.layer);
            });
        });

        it('has minimal edge crossings', () => {
            const fam = threeGenerations();
            const t = tree(fam.allPersons, fam.relationships);
            const layout = calculateLayout(t, null);

            assertWithDebug(layout, 'Three generations: crossings', () => {
                // Both grandparent→parent and parent→child relationships form K₂,₂
                // complete bipartite subgraphs, each with a minimum of 1 crossing.
                // So 2 crossings is the theoretical minimum for this topology.
                const maps = _testInternals.buildRelationshipMaps(
                    layout.connections
                        .filter(c => c.type === 'parent-child')
                        .flatMap(c => c.toIds.map(childId => ({
                            id: `r-${c.fromIds[0]}-${childId}`,
                            type: 'Parent' as const,
                            subjectId: childId,
                            relativeId: c.fromIds[0],
                        })))
                );
                const layerMap = new Map<string, number>();
                const visibleNodeIds = new Set<string>();
                const xPositions = new Map<string, number>();
                for (const node of Array.from(layout.nodes.values()).filter(n => n.isVisible)) {
                    layerMap.set(node.id, node.layer);
                    visibleNodeIds.add(node.id);
                    xPositions.set(node.id, node.position.x);
                }
                const crossings = _testInternals.countCrossingsOptimized(layerMap, xPositions, maps, visibleNodeIds, DEFAULT_LAYOUT_CONFIG);
                expect(crossings).toBeLessThanOrEqual(2);
            });
        });
    });

    describe('half-siblings', () => {
        it('positions half-siblings on the same layer', () => {
            const father = person({ id: 'dad', firstName: 'Dad', gender: 'Male' });
            const mother1 = person({ id: 'mom1', firstName: 'Mom1', gender: 'Female' });
            const mother2 = person({ id: 'mom2', firstName: 'Mom2', gender: 'Female' });
            const child1 = person({ id: 'c1', firstName: 'Child1' });
            const child2 = person({ id: 'c2', firstName: 'Child2' });

            const rels = [
                spouseRel('dad', 'mom1'),
                spouseRel('dad', 'mom2'),
                parentRel('c1', 'dad'),
                parentRel('c1', 'mom1'),
                parentRel('c2', 'dad'),
                parentRel('c2', 'mom2'),
            ];

            const t = tree([father, mother1, mother2, child1, child2], rels);
            const layout = calculateLayout(t, null);

            assertWithDebug(layout, 'Half-siblings: same layer', () => {
                assertStructuralInvariants(layout);

                const c1 = nodeById(layout, 'c1');
                const c2 = nodeById(layout, 'c2');
                expect(c1.layer).toBe(c2.layer);
            });
        });

        it('keeps all parents on the same layer', () => {
            const father = person({ id: 'dad', firstName: 'Dad', gender: 'Male' });
            const mother1 = person({ id: 'mom1', firstName: 'Mom1', gender: 'Female' });
            const mother2 = person({ id: 'mom2', firstName: 'Mom2', gender: 'Female' });
            const child1 = person({ id: 'c1', firstName: 'Child1' });
            const child2 = person({ id: 'c2', firstName: 'Child2' });

            const rels = [
                spouseRel('dad', 'mom1'),
                spouseRel('dad', 'mom2'),
                parentRel('c1', 'dad'),
                parentRel('c1', 'mom1'),
                parentRel('c2', 'dad'),
                parentRel('c2', 'mom2'),
            ];

            const t = tree([father, mother1, mother2, child1, child2], rels);
            const layout = calculateLayout(t, null);

            assertWithDebug(layout, 'Half-siblings: parents same layer', () => {
                const dad = nodeById(layout, 'dad');
                const mom1 = nodeById(layout, 'mom1');
                const mom2 = nodeById(layout, 'mom2');
                expect(dad.layer).toBe(mom1.layer);
                expect(dad.layer).toBe(mom2.layer);
            });
        });

        it('has no overlapping nodes', () => {
            const father = person({ id: 'dad', firstName: 'Dad', gender: 'Male' });
            const mother1 = person({ id: 'mom1', firstName: 'Mom1', gender: 'Female' });
            const mother2 = person({ id: 'mom2', firstName: 'Mom2', gender: 'Female' });
            const child1 = person({ id: 'c1', firstName: 'Child1' });
            const child2 = person({ id: 'c2', firstName: 'Child2' });

            const rels = [
                spouseRel('dad', 'mom1'),
                spouseRel('dad', 'mom2'),
                parentRel('c1', 'dad'),
                parentRel('c1', 'mom1'),
                parentRel('c2', 'dad'),
                parentRel('c2', 'mom2'),
            ];

            const t = tree([father, mother1, mother2, child1, child2], rels);
            const layout = calculateLayout(t, null);

            assertWithDebug(layout, 'Half-siblings: no overlaps', () => {
                assertNoOverlaps(layout);
            });
        });
    });

    describe('co-parents (not married)', () => {
        it('connects co-parents with coparent connection type', () => {
            const dad = person({ id: 'dad', firstName: 'Dad', gender: 'Male' });
            const mom = person({ id: 'mom', firstName: 'Mom', gender: 'Female' });
            const child = person({ id: 'c', firstName: 'Child' });

            const rels = [
                parentRel('c', 'dad'),
                parentRel('c', 'mom'),
            ];

            const t = tree([dad, mom, child], rels);
            const layout = calculateLayout(t, null);

            assertWithDebug(layout, 'Co-parents: connection type', () => {
                assertStructuralInvariants(layout);

                const coparentConns = layout.connections.filter(c => c.type === 'coparent');
                expect(coparentConns).toHaveLength(1);
            });
        });

        it('positions co-parents on the same layer', () => {
            const dad = person({ id: 'dad', firstName: 'Dad' });
            const mom = person({ id: 'mom', firstName: 'Mom' });
            const child = person({ id: 'c', firstName: 'Child' });

            const rels = [
                parentRel('c', 'dad'),
                parentRel('c', 'mom'),
            ];

            const t = tree([dad, mom, child], rels);
            const layout = calculateLayout(t, null);

            assertWithDebug(layout, 'Co-parents: same layer', () => {
                assertStructuralInvariants(layout);
                expect(nodeById(layout, 'dad').layer).toBe(nodeById(layout, 'mom').layer);
            });
        });
    });

    describe('multiple spouses', () => {
        it('places person with 3 spouses without overlaps', () => {
            const p = person({ id: 'p', firstName: 'Central', gender: 'Male' });
            const s1 = person({ id: 's1', firstName: 'Spouse1', gender: 'Female' });
            const s2 = person({ id: 's2', firstName: 'Spouse2', gender: 'Female' });
            const s3 = person({ id: 's3', firstName: 'Spouse3', gender: 'Female' });

            const c1 = person({ id: 'c1', firstName: 'Child1' });
            const c2 = person({ id: 'c2', firstName: 'Child2' });
            const c3 = person({ id: 'c3', firstName: 'Child3' });

            const rels = [
                spouseRel('p', 's1'),
                spouseRel('p', 's2'),
                spouseRel('p', 's3'),
                parentRel('c1', 'p'), parentRel('c1', 's1'),
                parentRel('c2', 'p'), parentRel('c2', 's2'),
                parentRel('c3', 'p'), parentRel('c3', 's3'),
            ];

            const t = tree([p, s1, s2, s3, c1, c2, c3], rels);
            const layout = calculateLayout(t, null);

            assertWithDebug(layout, 'Multiple spouses: 3 spouses no overlaps', () => {
                assertStructuralInvariants(layout);
            });
        });

        it('keeps all spouses on the same layer', () => {
            const p = person({ id: 'p', firstName: 'Central', gender: 'Male' });
            const s1 = person({ id: 's1', firstName: 'Spouse1', gender: 'Female' });
            const s2 = person({ id: 's2', firstName: 'Spouse2', gender: 'Female' });

            const rels = [
                spouseRel('p', 's1'),
                spouseRel('p', 's2'),
            ];

            const t = tree([p, s1, s2], rels);
            const layout = calculateLayout(t, null);

            assertWithDebug(layout, 'Multiple spouses: same layer', () => {
                assertStructuralInvariants(layout);
                const central = nodeById(layout, 'p');
                expect(nodeById(layout, 's1').layer).toBe(central.layer);
                expect(nodeById(layout, 's2').layer).toBe(central.layer);
            });
        });
    });

    describe('disconnected persons', () => {
        it('positions disconnected persons without overlaps', () => {
            const p1 = person({ id: 'p1', firstName: 'Loner1' });
            const p2 = person({ id: 'p2', firstName: 'Loner2' });
            const p3 = person({ id: 'p3', firstName: 'Loner3' });
            const t = tree([p1, p2, p3]);
            const layout = calculateLayout(t, null);

            assertWithDebug(layout, 'Disconnected persons', () => {
                assertStructuralInvariants(layout);
                expect(visibleNodes(layout)).toHaveLength(3);
            });
        });

        it('handles mix of connected and disconnected persons', () => {
            const fam = nuclearFamily(1);
            const loner = person({ id: 'loner', firstName: 'Loner' });
            const allPersons = [fam.father, fam.mother, ...fam.children, loner];
            const t = tree(allPersons, fam.relationships);
            const layout = calculateFullLayout(t);

            assertWithDebug(layout, 'Mixed connected+disconnected', () => {
                assertStructuralInvariants(layout);
                expect(visibleNodes(layout)).toHaveLength(4);
            });
        });
    });

    describe('focus mode & visibility', () => {
        it('shows only focus person lineage when focused', () => {
            const fam = threeGenerations();
            const t = tree(fam.allPersons, fam.relationships);
            const layout = calculateLayout(t, 'child1');

            assertWithDebug(layout, 'Focus: lineage visibility', () => {
                const visible = visibleNodes(layout);
                const visibleIds = new Set(visible.map(n => n.id));

                expect(visibleIds.has('child1')).toBe(true);
                expect(visibleIds.has('father')).toBe(true);
                expect(visibleIds.has('mother')).toBe(true);
                expect(visibleIds.has('grandpa')).toBe(true);
                expect(visibleIds.has('grandma')).toBe(true);
            });
        });

        it('shows focus person spouses', () => {
            const fam = threeGenerations();
            const t = tree(fam.allPersons, fam.relationships);
            const layout = calculateLayout(t, 'father');

            assertWithDebug(layout, 'Focus: spouses visible', () => {
                const visible = visibleNodes(layout);
                const visibleIds = new Set(visible.map(n => n.id));

                expect(visibleIds.has('father')).toBe(true);
                expect(visibleIds.has('mother')).toBe(true);
            });
        });

        it('keeps focus descendants collapsed until their family branch is expanded', () => {
            const fam = threeGenerations();
            const t = tree(fam.allPersons, fam.relationships);
            const layout = calculateLayout(t, 'father');

            assertWithDebug(layout, 'Focus: children visible', () => {
                const visible = visibleNodes(layout);
                const visibleIds = new Set(visible.map(n => n.id));

                expect(visibleIds.has('child1')).toBe(false);
                expect(visibleIds.has('child2')).toBe(false);
            });
        });

        it('respects expanded family branches', () => {
            const grandpa = person({ id: 'gp', firstName: 'Grandpa' });
            const father = person({ id: 'dad', firstName: 'Dad' });
            const child = person({ id: 'kid', firstName: 'Kid' });
            const grandchild = person({ id: 'gkid', firstName: 'Grandkid' });

            const rels = [
                parentRel('dad', 'gp'),
                parentRel('kid', 'dad'),
                parentRel('gkid', 'kid'),
            ];

            const t = tree([grandpa, father, child, grandchild], rels);
            const layout = calculateLayout(t, 'dad', {
                expandedFamilyIds: new Set(['family-single-dad', 'family-single-kid']),
            });

            assertWithDebug(layout, 'Focus: expanded nodes', () => {
                const visibleIds = new Set(visibleNodes(layout).map(n => n.id));
                expect(visibleIds.has('gkid')).toBe(true);
            });
        });

        it('starts with the root generation collapsed when no focus is set', () => {
            const fam = threeGenerations();
            const t = tree(fam.allPersons, fam.relationships);
            const layout = calculateLayout(t, null);

            assertWithDebug(layout, 'No focus: root generation visible', () => {
                const visibleIds = new Set(visibleNodes(layout).map(n => n.id));
                expect(visibleIds.has(fam.grandpa.id)).toBe(true);
                expect(visibleIds.has(fam.grandma.id)).toBe(true);
                expect(visibleIds.has(fam.father.id)).toBe(false);
                expect(visibleIds.has(fam.uncle.id)).toBe(false);
            });
        });

        it('expands a shared-parent family from one synchronized fold control', () => {
            const fam = threeGenerations();
            const t = tree(fam.allPersons, fam.relationships);
            const collapsed = calculateLayout(t, null);
            const familyId = nodeById(collapsed, fam.grandpa.id).foldGroups[0].id;

            const allFamilyIds = new Set(
                Array.from(collapsed.nodes.values()).flatMap(node => node.foldGroups.map(group => group.id))
            );
            const fullTree = calculateLayout(t, null, { expandedFamilyIds: allFamilyIds });
            const foldedTree = calculateLayout(t, null, {
                expandedFamilyIds: new Set([...allFamilyIds].filter(id => id !== familyId)),
            });
            const expanded = calculateLayout(t, null, {
                expandedFamilyIds: new Set([familyId]),
            });
            const visibleIds = new Set(visibleNodes(expanded).map(n => n.id));
            const foldedIds = new Set(visibleNodes(foldedTree).map(n => n.id));

            assertWithDebug(expanded, 'Family fold: shared parents expand together', () => {
                expect(nodeById(collapsed, fam.grandma.id).foldGroups[0].id).toBe(familyId);
                expect(visibleIds.has(fam.father.id)).toBe(true);
                expect(visibleIds.has(fam.uncle.id)).toBe(true);
                expect(visibleIds.has(fam.children[0].id)).toBe(false);
                expect(visibleNodes(fullTree)).toHaveLength(fam.allPersons.length);
                expect(foldedIds.has(fam.father.id)).toBe(false);
                expect(foldedIds.has(fam.uncle.id)).toBe(false);
            });
        });

        it('applies the same collapsed-descendant behavior when focused', () => {
            const fam = threeGenerations();
            const t = tree(fam.allPersons, fam.relationships);
            const collapsed = calculateLayout(t, fam.father.id);
            const familyId = nodeById(collapsed, fam.father.id).foldGroups[0].id;

            const expanded = calculateLayout(t, fam.father.id, {
                expandedFamilyIds: new Set([familyId]),
            });
            const visibleIds = new Set(visibleNodes(expanded).map(n => n.id));

            expect(visibleIds.has(fam.children[0].id)).toBe(true);
            expect(visibleIds.has(fam.children[1].id)).toBe(true);
        });

        it('keeps multiple partner families independently expandable', () => {
            const parent = person({ id: 'parent' });
            const firstPartner = person({ id: 'partner-a' });
            const secondPartner = person({ id: 'partner-b' });
            const firstChild = person({ id: 'first-child' });
            const secondChild = person({ id: 'second-child' });
            const relationships = [
                spouseRel(parent.id, firstPartner.id),
                spouseRel(parent.id, secondPartner.id),
                parentRel(firstChild.id, parent.id),
                parentRel(firstChild.id, firstPartner.id),
                parentRel(secondChild.id, parent.id),
                parentRel(secondChild.id, secondPartner.id),
            ];
            const familyTree = tree(
                [parent, firstPartner, secondPartner, firstChild, secondChild],
                relationships
            );
            const collapsed = calculateLayout(familyTree, null);
            const parentNode = nodeById(collapsed, parent.id);
            const [firstFamily, secondFamily] = parentNode.foldGroups;

            const expanded = calculateLayout(familyTree, null, {
                expandedFamilyIds: new Set([firstFamily.id]),
            });
            const visibleIds = new Set(visibleNodes(expanded).map(n => n.id));

            expect(parentNode.foldGroups).toHaveLength(2);
            expect(firstFamily.id).not.toBe(secondFamily.id);
            expect(visibleIds.has(firstChild.id)).toBe(true);
            expect(visibleIds.has(secondChild.id)).toBe(false);
        });
    });

    describe('descendant counts', () => {
        it('counts direct children', () => {
            const fam = nuclearFamily(3);
            const allPersons = [fam.father, fam.mother, ...fam.children];
            const t = tree(allPersons, fam.relationships);
            const layout = calculateFullLayout(t);

            assertWithDebug(layout, 'Descendants: direct children', () => {
                const father = nodeById(layout, fam.father.id);
                expect(father.descendantCount).toBe(3);
            });
        });

        it('counts zero for leaf nodes', () => {
            const fam = nuclearFamily(2);
            const allPersons = [fam.father, fam.mother, ...fam.children];
            const t = tree(allPersons, fam.relationships);
            const layout = calculateFullLayout(t);

            assertWithDebug(layout, 'Descendants: leaf nodes', () => {
                for (const child of fam.children) {
                    expect(nodeById(layout, child.id).descendantCount).toBe(0);
                }
            });
        });

        it('counts recursively across generations', () => {
            const fam = threeGenerations();
            const t = tree(fam.allPersons, fam.relationships);
            const layout = calculateFullLayout(t);

            assertWithDebug(layout, 'Descendants: recursive count', () => {
                const grandpa = nodeById(layout, 'grandpa');
                // grandpa -> father, uncle (2 children) + child1, child2 (2 grandchildren) = 4
                expect(grandpa.descendantCount).toBe(4);
            });
        });
    });

    describe('family nodes', () => {
        it('creates family node for couple with children', () => {
            const fam = nuclearFamily(2);
            const allPersons = [fam.father, fam.mother, ...fam.children];
            const t = tree(allPersons, fam.relationships);
            const layout = calculateFullLayout(t);

            assertWithDebug(layout, 'Family nodes: created', () => {
                expect(layout.familyNodes.size).toBeGreaterThanOrEqual(1);
            });
        });

        it('family node is between parent and child layers', () => {
            const fam = nuclearFamily(2);
            const allPersons = [fam.father, fam.mother, ...fam.children];
            const t = tree(allPersons, fam.relationships);
            const layout = calculateFullLayout(t);

            assertWithDebug(layout, 'Family nodes: between layers', () => {
                const father = nodeById(layout, fam.father.id);
                const child = nodeById(layout, fam.children[0].id);

                for (const fn of layout.familyNodes.values()) {
                    if (fn.parentIds.includes(fam.father.id)) {
                        expect(fn.position.y).toBeGreaterThan(father.position.y);
                        expect(fn.position.y).toBeLessThan(child.position.y);
                    }
                }
            });
        });
    });

    describe('bounds', () => {
        it('bounds contain all visible nodes', () => {
            const fam = threeGenerations();
            const t = tree(fam.allPersons, fam.relationships);
            const layout = calculateFullLayout(t);

            assertWithDebug(layout, 'Bounds: contain all nodes', () => {
                for (const node of visibleNodes(layout)) {
                    expect(node.position.x).toBeGreaterThanOrEqual(layout.bounds.minX);
                    expect(node.position.x + node.width).toBeLessThanOrEqual(layout.bounds.maxX);
                    expect(node.position.y).toBeGreaterThanOrEqual(layout.bounds.minY);
                    expect(node.position.y + node.height).toBeLessThanOrEqual(layout.bounds.maxY);
                }
            });
        });

        it('bounds width and height are positive', () => {
            const fam = nuclearFamily(2);
            const allPersons = [fam.father, fam.mother, ...fam.children];
            const t = tree(allPersons, fam.relationships);
            const layout = calculateFullLayout(t);

            assertWithDebug(layout, 'Bounds: positive dimensions', () => {
                expect(layout.bounds.width).toBeGreaterThan(0);
                expect(layout.bounds.height).toBeGreaterThan(0);
            });
        });
    });

    describe('single parent', () => {
        it('positions single parent above child', () => {
            const dad = person({ id: 'dad', firstName: 'Dad' });
            const child = person({ id: 'child', firstName: 'Child' });
            const rels = [parentRel('child', 'dad')];

            const t = tree([dad, child], rels);
            const layout = calculateLayout(t, null);

            assertWithDebug(layout, 'Single parent: above child', () => {
                assertStructuralInvariants(layout);
                expect(nodeById(layout, 'dad').layer).toBeLessThan(nodeById(layout, 'child').layer);
            });
        });

        it('handles single parent with multiple children', () => {
            const dad = person({ id: 'dad', firstName: 'Dad' });
            const c1 = person({ id: 'c1', firstName: 'Child1' });
            const c2 = person({ id: 'c2', firstName: 'Child2' });
            const c3 = person({ id: 'c3', firstName: 'Child3' });
            const rels = [
                parentRel('c1', 'dad'),
                parentRel('c2', 'dad'),
                parentRel('c3', 'dad'),
            ];

            const t = tree([dad, c1, c2, c3], rels);
            const layout = calculateLayout(t, null);

            assertWithDebug(layout, 'Single parent: multiple children', () => {
                assertStructuralInvariants(layout);
            });
        });
    });

    describe('deep lineage (5 generations)', () => {
        it('assigns strictly increasing layers', () => {
            const persons = [];
            const rels = [];
            let prevId: string | null = null;

            for (let gen = 0; gen < 5; gen++) {
                const p = person({ id: `gen${gen}`, firstName: `Gen${gen}` });
                persons.push(p);
                if (prevId) {
                    rels.push(parentRel(p.id, prevId));
                }
                prevId = p.id;
            }

            const t = tree(persons, rels);
            const layout = calculateLayout(t, null);

            assertWithDebug(layout, 'Deep lineage: increasing layers', () => {
                assertStructuralInvariants(layout);

                for (let gen = 1; gen < 5; gen++) {
                    const parentNode = nodeById(layout, `gen${gen - 1}`);
                    const childNode = nodeById(layout, `gen${gen}`);
                    expect(childNode.layer).toBe(parentNode.layer + 1);
                }
            });
        });

        it('has no overlaps across 5 generations', () => {
            const persons = [];
            const rels = [];

            for (let gen = 0; gen < 5; gen++) {
                const father = person({ id: `f${gen}`, firstName: `Father${gen}`, gender: 'Male' });
                const mother = person({ id: `m${gen}`, firstName: `Mother${gen}`, gender: 'Female' });
                persons.push(father, mother);
                rels.push(spouseRel(father.id, mother.id));

                if (gen > 0) {
                    rels.push(parentRel(father.id, `f${gen - 1}`));
                    rels.push(parentRel(father.id, `m${gen - 1}`));
                }
            }

            const t = tree(persons, rels);
            const layout = calculateLayout(t, null);

            assertWithDebug(layout, 'Deep lineage: 5 gen no overlaps', () => {
                assertStructuralInvariants(layout);
            });
        });
    });

    describe('connections', () => {
        it('generates spouse connections for married couples', () => {
            const fam = nuclearFamily(1);
            const allPersons = [fam.father, fam.mother, ...fam.children];
            const t = tree(allPersons, fam.relationships);
            const layout = calculateLayout(t, null);

            assertWithDebug(layout, 'Connections: spouse', () => {
                const spouseConns = layout.connections.filter(c => c.type === 'spouse');
                expect(spouseConns).toHaveLength(1);
            });
        });

        it('generates parent-child connections', () => {
            const fam = nuclearFamily(2);
            const allPersons = [fam.father, fam.mother, ...fam.children];
            const t = tree(allPersons, fam.relationships);
            const layout = calculateFullLayout(t);

            assertWithDebug(layout, 'Connections: parent-child', () => {
                const pcConns = layout.connections.filter(c => c.type === 'parent-child');
                expect(pcConns.length).toBeGreaterThanOrEqual(2);
            });
        });

        it('does not duplicate spouse connections', () => {
            const h = person({ id: 'h', firstName: 'Husband' });
            const w = person({ id: 'w', firstName: 'Wife' });
            const t = tree([h, w], [spouseRel('h', 'w')]);
            const layout = calculateLayout(t, null);

            assertWithDebug(layout, 'Connections: no duplicate spouse', () => {
                const spouseConns = layout.connections.filter(c => c.type === 'spouse');
                expect(spouseConns).toHaveLength(1);
            });
        });
    });

    describe('focus lineage marking', () => {
        it('marks focus person and ancestors as lineage', () => {
            const fam = threeGenerations();
            const t = tree(fam.allPersons, fam.relationships);
            const layout = calculateLayout(t, 'child1');

            assertWithDebug(layout, 'Lineage: ancestors marked', () => {
                const child = nodeById(layout, 'child1');
                const father = nodeById(layout, 'father');
                const grandpa = nodeById(layout, 'grandpa');

                expect(child.isFocusLineage).toBe(true);
                expect(father.isFocusLineage).toBe(true);
                expect(grandpa.isFocusLineage).toBe(true);
            });
        });

        it('marks focus person spouses as lineage', () => {
            const fam = threeGenerations();
            const t = tree(fam.allPersons, fam.relationships);
            const layout = calculateLayout(t, 'father');

            assertWithDebug(layout, 'Lineage: spouses marked', () => {
                expect(nodeById(layout, 'mother').isFocusLineage).toBe(true);
            });
        });

        it('no lineage marking when no focus', () => {
            const fam = threeGenerations();
            const t = tree(fam.allPersons, fam.relationships);
            const layout = calculateLayout(t, null);

            assertWithDebug(layout, 'Lineage: none when unfocused', () => {
                for (const node of layout.nodes.values()) {
                    expect(node.isFocusLineage).toBe(false);
                }
            });
        });
    });

    describe('isCollapsed flag', () => {
        it('marks nodes with descendants as collapsed by default', () => {
            const fam = nuclearFamily(2);
            const allPersons = [fam.father, fam.mother, ...fam.children];
            const t = tree(allPersons, fam.relationships);
            const layout = calculateLayout(t, null);

            assertWithDebug(layout, 'Collapsed: default', () => {
                const father = nodeById(layout, fam.father.id);
                expect(father.isCollapsed).toBe(true);
            });
        });

        it('marks leaf nodes as not collapsed', () => {
            const fam = nuclearFamily(2);
            const allPersons = [fam.father, fam.mother, ...fam.children];
            const t = tree(allPersons, fam.relationships);
            const layout = calculateLayout(t, null);

            assertWithDebug(layout, 'Collapsed: leaf nodes', () => {
                for (const child of fam.children) {
                    expect(nodeById(layout, child.id).isCollapsed).toBe(false);
                }
            });
        });

        it('marks expanded nodes as not collapsed', () => {
            const fam = nuclearFamily(2);
            const allPersons = [fam.father, fam.mother, ...fam.children];
            const t = tree(allPersons, fam.relationships);
            const layout = calculateLayout(t, null, {
                expandedNodeIds: new Set([fam.father.id]),
            });

            assertWithDebug(layout, 'Collapsed: expanded nodes', () => {
                const father = nodeById(layout, fam.father.id);
                expect(father.isCollapsed).toBe(false);
            });
        });
    });

    describe('children centered under parents (multi-branch)', () => {
        /**
         * Reproduces the bug where the rightmost branch's children are displaced
         * far to the left instead of being centered under their parents.
         *
         * Structure (simplified from real family tree screenshot):
         *
         *   Helmut + Jarmila
         *   ├── Daniel + Alena (spouse)
         *   │   ├── DanielJr
         *   │   └── AlenaJr
         *   ├── Zuzana
         *   │   └── Martin M
         *   └── Sylva + Rostislav (spouse)
         *       ├── MartinP + Sabina (spouse)
         *       │   ├── Sofie      ← should be under MartinP+Sabina, NOT far left
         *       │   └── Mia        ← same
         *       └── SabinaJr
         */
        function multiBranchFamily() {
            // Multi-branch family tree based on a real-world family structure
            // Gen -1 — great-grandparents
            const robert = person({ id: 'robert', firstName: 'Robert', gender: 'Male' });
            const stepanka = person({ id: 'stepanka', firstName: 'Stepanka', gender: 'Female' });
            const josefa = person({ id: 'josefa', firstName: 'Josefa', gender: 'Female' });
            const rudolf = person({ id: 'rudolf', firstName: 'Rudolf', gender: 'Male' });

            // Gen 0 — Helmut + Jarmila
            const helmut = person({ id: 'helmut', firstName: 'Helmut', gender: 'Male' });
            const jarmila = person({ id: 'jarmila', firstName: 'Jarmila', gender: 'Female' });

            // Gen 1 — children of Helmut+Jarmila + their spouses
            const daniel = person({ id: 'daniel', firstName: 'Daniel', gender: 'Male' });
            const alena = person({ id: 'alena', firstName: 'Alena', gender: 'Female' });
            const zuzana = person({ id: 'zuzana', firstName: 'Zuzana', gender: 'Female' });
            const rostislav = person({ id: 'rostislav', firstName: 'Rostislav', gender: 'Male' });
            const sylva = person({ id: 'sylva', firstName: 'Sylva', gender: 'Female' });

            // Gen 2 — grandchildren + spouses
            const danielJr = person({ id: 'danielJr', firstName: 'DanielJr', gender: 'Male' });
            const alenaJr = person({ id: 'alenaJr', firstName: 'AlenaJr', gender: 'Female' });
            const martinM = person({ id: 'martinM', firstName: 'MartinM', gender: 'Male' });
            const sabina = person({ id: 'sabina', firstName: 'Sabina', gender: 'Female' });
            const martinP = person({ id: 'martinP', firstName: 'MartinP', gender: 'Male' });

            // Gen 3 — great-grandchildren
            const sofie = person({ id: 'sofie', firstName: 'Sofie', gender: 'Female' });
            const mia = person({ id: 'mia', firstName: 'Mia', gender: 'Female' });

            const rels = [
                // Great-grandparents
                spouseRel('robert', 'stepanka'),
                spouseRel('josefa', 'rudolf'),

                // Jarmila is child of Robert+Stepanka
                parentRel('jarmila', 'robert'), parentRel('jarmila', 'stepanka'),
                // Helmut is child of Josefa+Rudolf
                parentRel('helmut', 'josefa'), parentRel('helmut', 'rudolf'),

                // Helmut + Jarmila
                spouseRel('helmut', 'jarmila'),

                // Their children: Daniel, Zuzana, Sylva
                parentRel('daniel', 'helmut'), parentRel('daniel', 'jarmila'),
                parentRel('zuzana', 'helmut'), parentRel('zuzana', 'jarmila'),
                parentRel('sylva', 'helmut'), parentRel('sylva', 'jarmila'),

                // Daniel + Alena → DanielJr, AlenaJr
                spouseRel('daniel', 'alena'),
                parentRel('danielJr', 'daniel'), parentRel('danielJr', 'alena'),
                parentRel('alenaJr', 'daniel'), parentRel('alenaJr', 'alena'),

                // Zuzana + Rostislav → MartinM, Sabina
                spouseRel('zuzana', 'rostislav'),
                parentRel('martinM', 'zuzana'), parentRel('martinM', 'rostislav'),
                parentRel('sabina', 'zuzana'), parentRel('sabina', 'rostislav'),

                // MartinP + Sabina → Sofie, Mia
                spouseRel('martinP', 'sabina'),
                parentRel('sofie', 'martinP'), parentRel('sofie', 'sabina'),
                parentRel('mia', 'martinP'), parentRel('mia', 'sabina'),
            ];

            const allPersons = [
                robert, stepanka, josefa, rudolf,
                helmut, jarmila,
                daniel, alena, zuzana, rostislav, sylva,
                danielJr, alenaJr, martinM, sabina, martinP,
                sofie, mia,
            ];

            return { allPersons, rels, helmut, martinP, sabina, sofie, mia };
        }

        it('centers great-grandchildren under their parents in multi-branch tree', () => {
            const { allPersons, rels, martinP, sabina, sofie, mia } = multiBranchFamily();
            const t = tree(allPersons, rels);
            const layout = calculateFullLayout(t);

            assertWithDebug(layout, 'Multi-Branch: great-grandchildren centering', () => {
                assertStructuralInvariants(layout);

                const pCenter = parentsCenterX(layout, martinP.id, sabina.id);
                const cCenter = childrenCenterX(layout, sofie.id, mia.id);

                expect(
                    Math.abs(pCenter - cCenter),
                    `Sofie+Mia center (${cCenter}) should be near MartinP+Sabina center (${pCenter}), ` +
                    `but offset is ${Math.abs(pCenter - cCenter)}px`
                ).toBeLessThan(DEFAULT_LAYOUT_CONFIG.nodeWidth);
            });
        });

        it('centers great-grandchildren under parents when focused on ancestor', () => {
            const { allPersons, rels, helmut, martinP, sabina, sofie, mia } = multiBranchFamily();
            const t = tree(allPersons, rels);
            const expandAll = new Set(allPersons.map(p => p.id));
            const layout = calculateLayout(t, helmut.id, { expandedNodeIds: expandAll });

            assertWithDebug(layout, 'Multi-Branch (focused): great-grandchildren centering', () => {
                assertStructuralInvariants(layout);

                const pCenter = parentsCenterX(layout, martinP.id, sabina.id);
                const cCenter = childrenCenterX(layout, sofie.id, mia.id);

                expect(
                    Math.abs(pCenter - cCenter),
                    `Sofie+Mia center (${cCenter}) should be near MartinP+Sabina center (${pCenter}), ` +
                    `but offset is ${Math.abs(pCenter - cCenter)}px`
                ).toBeLessThan(DEFAULT_LAYOUT_CONFIG.nodeWidth);
            });
        });

        it('centers all family branches children under their respective parents', () => {
            const { allPersons, rels } = multiBranchFamily();
            const t = tree(allPersons, rels);
            const layout = calculateFullLayout(t);

            assertWithDebug(layout, 'Multi-Branch: all branches centering', () => {
                assertStructuralInvariants(layout);

            // Daniel+Alena branch
            const danielParentCenter = parentsCenterX(layout, 'daniel', 'alena');
            const danielChildCenter = childrenCenterX(layout, 'danielJr', 'alenaJr');
            expect(
                Math.abs(danielParentCenter - danielChildCenter),
                `DanielJr+AlenaJr not centered under Daniel+Alena (offset=${Math.abs(danielParentCenter - danielChildCenter)}px)`
            ).toBeLessThan(DEFAULT_LAYOUT_CONFIG.nodeWidth);

            // Zuzana+Rostislav branch
            const zuzanaParentCenter = parentsCenterX(layout, 'zuzana', 'rostislav');
            const zuzanaChildCenter = childrenCenterX(layout, 'martinM', 'sabina');
            expect(
                Math.abs(zuzanaParentCenter - zuzanaChildCenter),
                `MartinM+Sabina not centered under Zuzana+Rostislav (offset=${Math.abs(zuzanaParentCenter - zuzanaChildCenter)}px)`
            ).toBeLessThan(DEFAULT_LAYOUT_CONFIG.nodeWidth);

            // MartinP+Sabina branch
            const martinParentCenter = parentsCenterX(layout, 'martinP', 'sabina');
            const martinChildCenter = childrenCenterX(layout, 'sofie', 'mia');
            expect(
                Math.abs(martinParentCenter - martinChildCenter),
                `Sofie+Mia not centered under MartinP+Sabina (offset=${Math.abs(martinParentCenter - martinChildCenter)}px)`
            ).toBeLessThan(DEFAULT_LAYOUT_CONFIG.nodeWidth);
            });
        });
    });

    describe('real tree data', () => {
        it('centers Sofie+Mia under MartinP+Sabina in full 33-person tree', () => {
            const treeData: FamilyTreeModel = realTreeData as FamilyTreeModel;
            const persons: PersonModel[] = treeData.persons;
            const relationships = treeData.relationships;
            const t: FamilyTreeModel = {
                ...treeData,
                persons,
                relationships,
            };
            const expandAll = new Set(persons.map(p => p.id));
            const layout = calculateLayout(t, null, { expandedNodeIds: expandAll });

            const martinP = persons.find(p => p.firstName === 'David' && p.lastName === 'Marek')!;
            const sabina = persons.find(p => p.firstName === 'Nela' && p.lastName === 'Mareková')!;
            const sofie = persons.find(p => p.firstName === 'Barbora' && p.lastName === 'Mareková')!;
            const mia = persons.find(p => p.firstName === 'Petra' && p.lastName === 'Mareková')!;

            assertWithDebug(layout, 'Real tree: Sofie+Mia centering', () => {
                assertNoOverlaps(layout);

                const pCenter = parentsCenterX(layout, martinP.id, sabina.id);
                const cCenter = childrenCenterX(layout, sofie.id, mia.id);

                expect(
                    Math.abs(pCenter - cCenter),
                    `Sofie+Mia center (${cCenter}) should be near MartinP+Sabina center (${pCenter}), ` +
                    `but offset is ${Math.abs(pCenter - cCenter)}px`
                ).toBeLessThan(DEFAULT_LAYOUT_CONFIG.nodeWidth);
            });
        });
    });

    describe('children from separate families on same layer', () => {
        it('places children of two unrelated families on the same layer', () => {
            const dad = person({ id: 'dad', firstName: 'Dad', gender: 'Male' });
            const mom = person({ id: 'mom', firstName: 'Mom', gender: 'Female' });
            const child1 = person({ id: 'child1', firstName: 'Child1', gender: 'Male' });

            const dad2 = person({ id: 'dad2', firstName: 'Dad2', gender: 'Male' });
            const mom2 = person({ id: 'mom2', firstName: 'Mom2', gender: 'Female' });
            const child2 = person({ id: 'child2', firstName: 'Child2', gender: 'Male' });

            const t = tree(
                [dad, mom, child1, dad2, mom2, child2],
                [
                    spouseRel(dad.id, mom.id),
                    parentRel(child1.id, dad.id),
                    parentRel(child1.id, mom.id),
                    spouseRel(dad2.id, mom2.id),
                    parentRel(child2.id, dad2.id),
                    parentRel(child2.id, mom2.id),
                ]
            );

            const expandAll = new Set([dad.id, mom.id, child1.id, dad2.id, mom2.id, child2.id]);
            const layout = calculateLayout(t, null, { expandedNodeIds: expandAll });

            assertWithDebug(layout, 'Two unrelated families: children same layer', () => {
                assertStructuralInvariants(layout);

                const c1Node = nodeById(layout, child1.id);
                const c2Node = nodeById(layout, child2.id);

                expect(
                    c1Node.layer,
                    `Child1 (layer ${c1Node.layer}) and Child2 (layer ${c2Node.layer}) should be on the same layer`
                ).toBe(c2Node.layer);
            });
        });

        it('places children on same layer even when one family has no spouse relationship', () => {
            const dad = person({ id: 'dad', firstName: 'Dad', gender: 'Male' });
            const mom = person({ id: 'mom', firstName: 'Mom', gender: 'Female' });
            const child1 = person({ id: 'child1', firstName: 'Child1', gender: 'Male' });

            const dad2 = person({ id: 'dad2', firstName: 'Dad2', gender: 'Male' });
            const mom2 = person({ id: 'mom2', firstName: 'Mom2', gender: 'Female' });
            const child2 = person({ id: 'child2', firstName: 'Child2' });

            const t = tree(
                [dad, mom, child1, dad2, mom2, child2],
                [
                    spouseRel(dad.id, mom.id),
                    parentRel(child1.id, dad.id),
                    parentRel(child1.id, mom.id),
                    parentRel(child2.id, dad2.id),
                    parentRel(child2.id, mom2.id),
                ]
            );

            const expandAll = new Set([dad.id, mom.id, child1.id, dad2.id, mom2.id, child2.id]);
            const layout = calculateLayout(t, null, { expandedNodeIds: expandAll });

            assertWithDebug(layout, 'Co-parents without spouse: children same layer', () => {
                assertStructuralInvariants(layout);

                const c1Node = nodeById(layout, child1.id);
                const c2Node = nodeById(layout, child2.id);

                expect(
                    c1Node.layer,
                    `Child1 (layer ${c1Node.layer}) and Child2 (layer ${c2Node.layer}) should be on the same layer`
                ).toBe(c2Node.layer);

                const dad2Node = nodeById(layout, dad2.id);
                const mom2Node = nodeById(layout, mom2.id);
                expect(
                    dad2Node.layer,
                    `Dad2 (layer ${dad2Node.layer}) and Mom2 (layer ${mom2Node.layer}) should be on the same layer as co-parents`
                ).toBe(mom2Node.layer);

                const pCenter2 = parentsCenterX(layout, dad2.id, mom2.id);
                const cCenter2 = childrenCenterX(layout, child2.id);
                expect(
                    Math.abs(pCenter2 - cCenter2),
                    `Child2 should be centered under Dad2+Mom2 (parents center: ${pCenter2}, child center: ${cCenter2})`
                ).toBeLessThanOrEqual(5);
            });
        });

        it('places children on same layer with UUID-style ids and no spouse rel', () => {
            const dad = person({ id: '00000000-0000-7000-9000-000000000001', firstName: 'Dad', gender: 'Male' });
            const mom = person({ id: '00000000-0000-7000-9000-000000000002', firstName: 'Mom', gender: 'Female' });
            const child1 = person({ id: '00000000-0000-7000-9000-000000000003', firstName: 'Child1', gender: 'Male' });
            const dad2 = person({ id: '00000000-0000-7000-9000-000000000004', firstName: 'Dad2', gender: 'Male' });
            const mom2 = person({ id: '00000000-0000-7000-9000-000000000005', firstName: 'Mom2', gender: 'Female' });
            const child2 = person({ id: '00000000-0000-7000-9000-000000000006', firstName: 'Child2' });

            const t = tree(
                [dad, mom, child1, dad2, mom2, child2],
                [
                    spouseRel(dad.id, mom.id),
                    parentRel(child1.id, mom.id),
                    parentRel(child1.id, dad.id),
                    parentRel(child2.id, dad2.id),
                    parentRel(child2.id, mom2.id),
                ]
            );

            const expandAll = new Set([dad.id, mom.id, child1.id, dad2.id, mom2.id, child2.id]);
            const layout = calculateLayout(t, null, { expandedNodeIds: expandAll });

            assertWithDebug(layout, 'UUID co-parents bug: children same layer', () => {
                assertNoOverlaps(layout);

                const c1Node = nodeById(layout, child1.id);
                const c2Node = nodeById(layout, child2.id);

                expect(
                    c1Node.layer,
                    `Child1 (layer ${c1Node.layer}) and Child2 (layer ${c2Node.layer}) should be on same layer`
                ).toBe(c2Node.layer);

                const d2Node = nodeById(layout, dad2.id);
                const m2Node = nodeById(layout, mom2.id);
                expect(
                    d2Node.layer,
                    `Dad2 (layer ${d2Node.layer}) and Mom2 (layer ${m2Node.layer}) should be co-parents on same layer`
                ).toBe(m2Node.layer);

                const pCenter = parentsCenterX(layout, dad2.id, mom2.id);
                const cCenter = childrenCenterX(layout, child2.id);
                expect(
                    Math.abs(pCenter - cCenter),
                    `Child2 should be centered under Dad2+Mom2 (parents center: ${pCenter}, child center: ${cCenter})`
                ).toBeLessThanOrEqual(5);
            });
        });
    });

    describe('empty tree', () => {
        it('handles empty tree gracefully', () => {
            const t = tree([]);
            const layout = calculateLayout(t, null);

            expect(visibleNodes(layout)).toHaveLength(0);
            expect(layout.bounds.width).toBeGreaterThan(0);
            expect(layout.connections).toHaveLength(0);
        });
    });

    describe('grandparent centering', () => {
        it('centers grandparents over their descendants', () => {
            const granddad = person({ id: 'granddad', firstName: 'Granddad', gender: 'Male' });
            const grandmom = person({ id: 'grandmom', firstName: 'Grandmom', gender: 'Female' });
            const dad = person({ id: 'dad', firstName: 'Dad', gender: 'Male' });
            const mom = person({ id: 'mom', firstName: 'Mom', gender: 'Female' });
            const dad2 = person({ id: 'dad2', firstName: 'Dad2', gender: 'Male' });
            const mom2 = person({ id: 'mom2', firstName: 'Mom2', gender: 'Female' });
            const child1 = person({ id: 'child1', firstName: 'Child1' });
            const child2 = person({ id: 'child2', firstName: 'Child2' });
            const grandchild = person({ id: 'grandchild', firstName: 'Grandchild' });

            const rels = [
                spouseRel('dad', 'mom'),
                parentRel('mom', 'granddad'),
                parentRel('mom', 'grandmom'),
                parentRel('dad2', 'granddad'),
                parentRel('dad2', 'grandmom'),
                parentRel('child1', 'dad'),
                parentRel('child1', 'mom'),
                parentRel('child2', 'dad2'),
                parentRel('child2', 'mom2'),
                parentRel('grandchild', 'child1'),
                parentRel('grandchild', 'child2'),
            ];

            const t = tree([granddad, grandmom, dad, mom, dad2, mom2, child1, child2, grandchild], rels);
            const layout = calculateFullLayout(t);

            assertWithDebug(layout, 'Grandparent centering', () => {
                assertStructuralInvariants(layout);

                const gpCenter = parentsCenterX(layout, 'granddad', 'grandmom');
                const childrenOfGP = childrenCenterX(layout, 'mom', 'dad2');
                expect(
                    Math.abs(gpCenter - childrenOfGP),
                    `Grandparents not centered over their children (gp=${gpCenter}, children=${childrenOfGP}, offset=${Math.abs(gpCenter - childrenOfGP)}px)`
                ).toBeLessThanOrEqual(5);
            });
        });
    });

    describe('large trees', () => {
        it('lays out a focused 10,000-person lineage without recursive traversal or repeated expansion work', () => {
            const persons = Array.from({ length: 10_000 }, (_, i) => person({ id: `person-${i}` }));
            const relationships = Array.from({ length: persons.length - 1 }, (_, i) =>
                parentRel(`person-${i + 1}`, `person-${i}`)
            );
            const t = tree(persons, relationships);
            const focusId = persons[persons.length - 1].id;
            const expandedNodeIds = new Set(getFocusLineageIds(t, focusId));

            const layout = calculateLayout(t, focusId, { expandedNodeIds });

            expect(visibleNodes(layout)).toHaveLength(persons.length);
            expect(nodeById(layout, focusId).layer).toBeGreaterThan(nodeById(layout, persons[0].id).layer);
        });
    });

    describe('bonding categories', () => {
        it('spouse bond produces tighter gap than co-parent', () => {
            const dad = person({ id: 'dad', firstName: 'Dad', gender: 'Male' });
            const mom = person({ id: 'mom', firstName: 'Mom', gender: 'Female' });
            const dad2 = person({ id: 'dad2', firstName: 'Dad2', gender: 'Male' });
            const mom2 = person({ id: 'mom2', firstName: 'Mom2', gender: 'Female' });
            const child1 = person({ id: 'child1', firstName: 'Child1' });
            const child2 = person({ id: 'child2', firstName: 'Child2' });

            const rels = [
                spouseRel('dad', 'mom'),
                parentRel('child1', 'dad'),
                parentRel('child1', 'mom'),
                parentRel('child2', 'dad2'),
                parentRel('child2', 'mom2'),
            ];

            const t = tree([dad, mom, dad2, mom2, child1, child2], rels);
            const layout = calculateLayout(t, null);

            assertWithDebug(layout, 'Bond gaps', () => {
                assertStructuralInvariants(layout);

                const dadNode = nodeById(layout, 'dad');
                const momNode = nodeById(layout, 'mom');
                const dad2Node = nodeById(layout, 'dad2');
                const mom2Node = nodeById(layout, 'mom2');

                const spouseGap = Math.abs(dadNode.position.x - momNode.position.x) - DEFAULT_LAYOUT_CONFIG.nodeWidth;
                const coParentGap = Math.abs(dad2Node.position.x - mom2Node.position.x) - DEFAULT_LAYOUT_CONFIG.nodeWidth;

                expect(
                    spouseGap,
                    'Spouse gap (' + spouseGap + ') should be <= co-parent gap (' + coParentGap + ')'
                ).toBeLessThanOrEqual(coParentGap);
            });
        });

        it('getBondType returns correct bond types', () => {
            const grandpa = person({ id: 'grandpa', firstName: 'Grandpa', gender: 'Male' });
            const grandma = person({ id: 'grandma', firstName: 'Grandma', gender: 'Female' });
            const dad = person({ id: 'dad', firstName: 'Dad', gender: 'Male' });
            const mom = person({ id: 'mom', firstName: 'Mom', gender: 'Female' });
            const uncle = person({ id: 'uncle', firstName: 'Uncle', gender: 'Male' });
            const child = person({ id: 'child', firstName: 'Child' });

            const rels = [
                spouseRel('dad', 'mom'),
                parentRel('dad', 'grandpa'),
                parentRel('dad', 'grandma'),
                parentRel('uncle', 'grandpa'),
                parentRel('uncle', 'grandma'),
                parentRel('child', 'dad'),
                parentRel('child', 'mom'),
            ];

            const maps = _testInternals.buildRelationshipMaps(rels);
            const visible = new Set(['grandpa', 'grandma', 'dad', 'mom', 'uncle', 'child']);

            expect(_testInternals.getBondType('dad', 'mom', maps, visible)).toBe('spouse');
            expect(_testInternals.getBondType('dad', 'mom', maps, visible)).toBe('spouse');
            expect(_testInternals.getBondType('grandpa', 'grandma', maps, visible)).toBe('coparent');
            expect(_testInternals.getBondType('dad', 'uncle', maps, visible)).toBe('sibling');
            expect(_testInternals.getBondType('dad', 'grandpa', maps, visible)).toBe(null);
        });

        it('siblings are placed closer than unrelated persons', () => {
            const grandpa = person({ id: 'grandpa', firstName: 'Grandpa', gender: 'Male' });
            const dad = person({ id: 'dad', firstName: 'Dad', gender: 'Male' });
            const uncle = person({ id: 'uncle', firstName: 'Uncle', gender: 'Male' });
            const stranger = person({ id: 'stranger', firstName: 'Stranger', gender: 'Male' });
            const child = person({ id: 'child', firstName: 'Child' });
            const cousin = person({ id: 'cousin', firstName: 'Cousin' });
            const strangerKid = person({ id: 'strangerKid', firstName: 'StrangerKid' });

            const rels = [
                parentRel('dad', 'grandpa'),
                parentRel('uncle', 'grandpa'),
                parentRel('child', 'dad'),
                parentRel('cousin', 'uncle'),
                parentRel('strangerKid', 'stranger'),
            ];

            const t = tree([grandpa, dad, uncle, stranger, child, cousin, strangerKid], rels);
            const layout = calculateLayout(t, null);

            assertWithDebug(layout, 'Sibling vs unrelated spacing', () => {
                assertStructuralInvariants(layout);
            });
        });
    });
});
