import { describe, expect, it } from 'vitest';
import {
    calculateLayout,
    createTreeGraphIndex,
    getDescendantIds
} from '../layoutEngine';
import { parentRel, person, threeGenerations, tree } from './treeBuilder';

describe('root view layout', () => {
    it('shows all descendants without ancestors when focused on a root view', () => {
        const family = threeGenerations();
        const grandchild = person({ id: 'grandchild', firstName: 'Grandchild' });
        const relationships = [
            ...family.relationships,
            parentRel(grandchild.id, family.children[0].id)
        ];
        const familyTree = tree([...family.allPersons, grandchild], relationships);
        const graphIndex = createTreeGraphIndex(familyTree);
        const expandedNodeIds = new Set(getDescendantIds(family.father.id, graphIndex));

        const layout = calculateLayout(familyTree, family.father.id, {
            descendantsOnly: true,
            expandedNodeIds,
            graphIndex
        });
        const visiblePersonIds = new Set(
            [...layout.nodes.values()].filter(node => node.isVisible).map(node => node.id)
        );

        expect(visiblePersonIds).toEqual(new Set([
            family.father.id,
            family.mother.id,
            ...family.children.map(child => child.id),
            grandchild.id
        ]));
    });
});
