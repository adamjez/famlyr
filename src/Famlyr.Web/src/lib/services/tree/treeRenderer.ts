import { Application, Container, Graphics, Rectangle, Text, TextStyle, FederatedPointerEvent, Sprite, Texture, Assets } from 'pixi.js';
import type { TreeLayout, TreeNode, TreeConnection, Viewport, LODLevel, FamilyNode } from '$lib/types/tree';
import { LOD_CONFIGS } from '$lib/types/tree';
import type { Gender, PersonModel } from '$lib/types/api';
import { t } from '$lib/i18n.svelte';

const COLORS = {
    nodeMale: 0x525f80,
    nodeFemale: 0x9a8a6c,
    nodeOther: 0x317876,
    nodeUnknown: 0x868e96,
    nodeBorder: 0x343a40,
    nodeSelected: 0x66789b,
    nodeParent: 0x2d9a5d,
    nodeChild: 0xc96b2e,
    connectionLine: 0xadb5bd,
    connectionHighlight: 0x4a90d9,
    textPrimary: 0xffffff,
    textSecondary: 0xf1f3f5,
    background: 0xf8f9fa
};

interface WorldBounds {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

const SPATIAL_CELL_SIZE = 512;
const FOLD_TRANSITION_DURATION = 300;

function getNodeColor(gender: Gender): number {
    switch (gender) {
        case 'Male': return COLORS.nodeMale;
        case 'Female': return COLORS.nodeFemale;
        case 'Other': return COLORS.nodeOther;
        default: return COLORS.nodeUnknown;
    }
}

export interface TreeRendererOptions {
    onNodeClick?: (nodeId: string) => void;
    onFoldToggle?: (familyId: string) => void;
}

export class TreeRenderer {
    private app: Application | null = null;
    private treeContainer: Container | null = null;
    private nodeSprites: Map<string, Container> = new Map();
    private layout: TreeLayout | null = null;
    private options: TreeRendererOptions;
    private selectedNodeId: string | null = null;
    private highlightedParentIds: Set<string> = new Set();
    private highlightedChildIds: Set<string> = new Set();
    private photoTextures: Map<string, Texture> = new Map();
    private photoAssetUrls = new Set<string>();
    private pendingPhotoLoads = new Set<Promise<void>>();
    private photoContainers: Map<string, Container> = new Map();
    private currentLOD: LODLevel = 3;
    private viewport: Viewport = { x: 0, y: 0, zoom: 1, width: 0, height: 0 };
    private spatialCells = new Map<string, TreeNode[]>();
    private spatialNodes: TreeNode[] = [];
    private renderCoverage: WorldBounds | null = null;
    private transitionAnimationFrameId: number | null = null;
    private transitioningNodeIds: Set<string> | null = null;
    private isDestroyed = false;

    constructor(options: TreeRendererOptions = {}) {
        this.options = options;
    }

    setLOD(lod: LODLevel): void {
        this.currentLOD = lod;
    }

    async initialize(canvas: HTMLCanvasElement, width: number, height: number): Promise<void> {
        this.app = new Application();

        await this.app.init({
            canvas,
            width,
            height,
            backgroundColor: COLORS.background,
            antialias: true,
            resolution: window.devicePixelRatio || 1,
            autoDensity: true
        });

        this.treeContainer = new Container();
        this.app.stage.addChild(this.treeContainer);
    }

    render(layout: TreeLayout, viewport: Viewport = this.viewport, animateFold = false): void {
        if (!this.app || !this.treeContainer) return;

        const previousLayout = this.layout;
        const outgoingNodes = animateFold && previousLayout
            ? this.queryNodes(this.viewportBounds(viewport, 1))
                .filter(node => !layout.nodes.get(node.id)?.isVisible)
            : [];
        const enteringNodeIds = new Set<string>();
        if (animateFold && previousLayout) {
            for (const node of layout.nodes.values()) {
                if (node.isVisible && !previousLayout.nodes.get(node.id)?.isVisible) {
                    enteringNodeIds.add(node.id);
                }
            }
        }

        this.viewport = viewport;
        this.applyViewport(viewport);
        this.layout = layout;
        this.transitioningNodeIds = enteringNodeIds;
        this.buildSpatialIndex(layout);
        this.renderVisibleContent();
        this.transitioningNodeIds = null;

        if (animateFold) this.animateFoldTransition(enteringNodeIds, outgoingNodes, previousLayout);
    }

    private buildSpatialIndex(layout: TreeLayout): void {
        this.spatialCells.clear();
        this.spatialNodes = [];

        for (const node of layout.nodes.values()) {
            if (!node.isVisible) continue;

            this.spatialNodes.push(node);
            const minCellX = Math.floor(node.position.x / SPATIAL_CELL_SIZE);
            const maxCellX = Math.floor((node.position.x + node.width) / SPATIAL_CELL_SIZE);
            const minCellY = Math.floor(node.position.y / SPATIAL_CELL_SIZE);
            const maxCellY = Math.floor((node.position.y + node.height) / SPATIAL_CELL_SIZE);

            for (let cellX = minCellX; cellX <= maxCellX; cellX++) {
                for (let cellY = minCellY; cellY <= maxCellY; cellY++) {
                    const key = `${cellX}:${cellY}`;
                    const cell = this.spatialCells.get(key) ?? [];
                    cell.push(node);
                    this.spatialCells.set(key, cell);
                }
            }
        }
    }

    private viewportBounds(viewport: Viewport, overscan: number): WorldBounds {
        const zoom = Math.max(viewport.zoom, 0.001);
        const width = viewport.width / zoom;
        const height = viewport.height / zoom;
        const left = -(viewport.width / 2 + viewport.x) / zoom;
        const top = -(viewport.height / 2 + viewport.y) / zoom;
        const paddingX = width * overscan;
        const paddingY = height * overscan;

        return {
            left: left - paddingX,
            top: top - paddingY,
            right: left + width + paddingX,
            bottom: top + height + paddingY
        };
    }

    private queryNodes(bounds: WorldBounds): TreeNode[] {
        const layoutBounds = this.layout?.bounds;
        if (
            layoutBounds &&
            bounds.left <= layoutBounds.minX &&
            bounds.top <= layoutBounds.minY &&
            bounds.right >= layoutBounds.maxX &&
            bounds.bottom >= layoutBounds.maxY
        ) {
            return this.spatialNodes;
        }

        const minCellX = Math.floor(bounds.left / SPATIAL_CELL_SIZE);
        const maxCellX = Math.floor(bounds.right / SPATIAL_CELL_SIZE);
        const minCellY = Math.floor(bounds.top / SPATIAL_CELL_SIZE);
        const maxCellY = Math.floor(bounds.bottom / SPATIAL_CELL_SIZE);
        const cellCount = (maxCellX - minCellX + 1) * (maxCellY - minCellY + 1);
        const candidates = new Map<string, TreeNode>();

        if (cellCount > this.spatialCells.size * 2) {
            for (const node of this.spatialNodes) candidates.set(node.id, node);
        } else {
            for (let cellX = minCellX; cellX <= maxCellX; cellX++) {
                for (let cellY = minCellY; cellY <= maxCellY; cellY++) {
                    for (const node of this.spatialCells.get(`${cellX}:${cellY}`) ?? []) {
                        candidates.set(node.id, node);
                    }
                }
            }
        }

        return [...candidates.values()].filter(node =>
            node.position.x <= bounds.right &&
            node.position.x + node.width >= bounds.left &&
            node.position.y <= bounds.bottom &&
            node.position.y + node.height >= bounds.top
        );
    }

    private findNodeAt(x: number, y: number): TreeNode | null {
        const cell = this.spatialCells.get(
            `${Math.floor(x / SPATIAL_CELL_SIZE)}:${Math.floor(y / SPATIAL_CELL_SIZE)}`
        );
        if (!cell) return null;

        for (let i = cell.length - 1; i >= 0; i--) {
            const node = cell[i];
            if (
                x >= node.position.x &&
                x <= node.position.x + node.width &&
                y >= node.position.y &&
                y <= node.position.y + node.height
            ) {
                return node;
            }
        }
        return null;
    }

    private clearRenderedContent(): void {
        if (!this.treeContainer) return;

        if (this.transitionAnimationFrameId !== null) {
            cancelAnimationFrame(this.transitionAnimationFrameId);
            this.transitionAnimationFrameId = null;
        }
        for (const child of this.treeContainer.removeChildren()) {
            child.destroy({ children: true });
        }
        this.nodeSprites.clear();
        this.photoContainers.clear();
    }

    private renderVisibleContent(): void {
        if (!this.treeContainer || !this.layout) return;

        this.clearRenderedContent();
        const coverage = this.viewportBounds(this.viewport, 1);
        this.renderCoverage = coverage;
        const nodes = this.queryNodes(coverage);
        const connectionNodeIds = new Set<string>();

        for (const node of nodes) {
            connectionNodeIds.add(node.id);
            for (const id of node.parentIds) connectionNodeIds.add(id);
            for (const id of node.childIds) connectionNodeIds.add(id);
            for (const id of node.spouseIds) connectionNodeIds.add(id);
        }

        this.renderConnections(this.layout, connectionNodeIds);
        if (this.currentLOD === 1) {
            const transitioningNodes = nodes.filter(node => this.transitioningNodeIds?.has(node.id));
            const staticNodes = nodes.filter(node => !this.transitioningNodeIds?.has(node.id));
            this.renderBatchedLOD1Nodes(staticNodes);
            for (const node of transitioningNodes) this.renderNode(node);
        } else {
            for (const node of nodes) this.renderNode(node);
        }
    }

    private animateFoldTransition(
        enteringNodeIds: Set<string>,
        outgoingNodes: TreeNode[],
        previousLayout: TreeLayout | null
    ): void {
        if (
            !this.treeContainer
            || enteringNodeIds.size === 0 && outgoingNodes.length === 0
            || window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ) return;

        const animations: Array<{
            container: Container;
            startX: number;
            startY: number;
            endX: number;
            endY: number;
            startAlpha: number;
            endAlpha: number;
        }> = [];
        const enteringNodes = new Set(enteringNodeIds);

        for (const nodeId of enteringNodeIds) {
            const node = this.layout?.nodes.get(nodeId);
            const container = this.nodeSprites.get(nodeId);
            if (!node || !container) continue;

            const origin = this.getTransitionOrigin(node, this.layout!);
            container.position.set(origin.x, origin.y);
            container.alpha = 0;
            animations.push({
                container,
                startX: origin.x,
                startY: origin.y,
                endX: node.position.x,
                endY: node.position.y,
                startAlpha: 0,
                endAlpha: 1
            });
        }

        for (const node of outgoingNodes) {
            if (!previousLayout) continue;
            const container = this.renderNode(node, false);
            if (!container) continue;

            const origin = this.getTransitionOrigin(node, previousLayout);
            animations.push({
                container,
                startX: node.position.x,
                startY: node.position.y,
                endX: origin.x,
                endY: origin.y,
                startAlpha: 1,
                endAlpha: 0
            });
        }

        if (animations.length === 0) return;

        const startTime = performance.now();
        const animate = (currentTime: number) => {
            const progress = Math.min((currentTime - startTime) / FOLD_TRANSITION_DURATION, 1);
            const easedProgress = 1 - Math.pow(1 - progress, 3);

            for (const animation of animations) {
                animation.container.position.set(
                    animation.startX + (animation.endX - animation.startX) * easedProgress,
                    animation.startY + (animation.endY - animation.startY) * easedProgress
                );
                animation.container.alpha = animation.startAlpha
                    + (animation.endAlpha - animation.startAlpha) * easedProgress;
            }

            if (progress < 1) {
                this.transitionAnimationFrameId = requestAnimationFrame(animate);
                return;
            }

            for (const node of outgoingNodes) {
                const container = this.nodeSprites.get(node.id);
                if (!container || enteringNodes.has(node.id)) continue;
                this.nodeSprites.delete(node.id);
                this.photoContainers.delete(node.id);
                this.treeContainer?.removeChild(container);
                container.destroy({ children: true });
            }
            this.transitionAnimationFrameId = null;
        };

        this.transitionAnimationFrameId = requestAnimationFrame(animate);
    }

    private getTransitionOrigin(node: TreeNode, layout: TreeLayout): { x: number; y: number } {
        const parent = node.parentIds
            .map(id => layout.nodes.get(id))
            .find(candidate => candidate?.isVisible);
        if (!parent) return node.position;

        return {
            x: parent.position.x + (parent.width - node.width) / 2,
            y: parent.position.y + (parent.height - node.height) / 2
        };
    }

    private isViewportCovered(viewport: Viewport): boolean {
        if (!this.renderCoverage) return false;
        const bounds = this.viewportBounds(viewport, 0.25);
        return bounds.left >= this.renderCoverage.left
            && bounds.top >= this.renderCoverage.top
            && bounds.right <= this.renderCoverage.right
            && bounds.bottom <= this.renderCoverage.bottom;
    }

    private renderConnections(layout: TreeLayout, relevantNodeIds: Set<string>): void {
        if (!this.treeContainer) return;

        const graphics = new Graphics();
        this.treeContainer.addChild(graphics);

        if (layout.familyNodes.size > 0) {
            this.drawFamilyNodeConnections(graphics, layout, relevantNodeIds);
        }

        for (const connection of layout.connections) {
            if (
                !connection.fromIds.some(id => relevantNodeIds.has(id)) &&
                !connection.toIds.some(id => relevantNodeIds.has(id))
            ) {
                continue;
            }

            if (connection.type === 'spouse') {
                this.drawSpouseConnection(graphics, connection, layout);
            } else if (connection.type === 'coparent') {
                this.drawCoParentConnection(graphics, connection, layout);
            } else if (layout.familyNodes.size === 0) {
                this.drawParentChildConnection(graphics, connection, layout);
            }
        }
    }

    private hline(g: Graphics, x1: number, x2: number, y: number, hl: boolean): void {
        if (Math.abs(x1 - x2) < 0.5) return;
        g.moveTo(x1, y);
        g.lineTo(x2, y);
        g.stroke({ width: hl ? 3 : 2, color: hl ? COLORS.connectionHighlight : COLORS.connectionLine });
    }

    private vline(g: Graphics, x: number, y1: number, y2: number, hl: boolean): void {
        if (Math.abs(y1 - y2) < 0.5) return;
        g.moveTo(x, y1);
        g.lineTo(x, y2);
        g.stroke({ width: hl ? 3 : 2, color: hl ? COLORS.connectionHighlight : COLORS.connectionLine });
    }

    private drawFamilyNodeConnections(
        graphics: Graphics,
        layout: TreeLayout,
        relevantNodeIds: Set<string>
    ): void {
        // Draw all base connectors first, then overlay highlighted lineage segments
        // on top so the highlight is never hidden behind a later base stroke.
        const highlightPass: Array<() => void> = [];

        for (const familyNode of layout.familyNodes.values()) {
            if (
                !familyNode.parentIds.some(id => relevantNodeIds.has(id)) &&
                !familyNode.childIds.some(id => relevantNodeIds.has(id))
            ) {
                continue;
            }

            const parents = familyNode.parentIds
                .map(id => {
                    const node = layout.nodes.get(id);
                    if (!node || !node.isVisible) return null;
                    return { id, x: node.position.x + node.width / 2, y: node.position.y + node.height };
                })
                .filter((p): p is { id: string; x: number; y: number } => p !== null);
            if (parents.length === 0) continue;

            const children = familyNode.childIds
                .map(id => {
                    const node = layout.nodes.get(id);
                    if (!node || !node.isVisible) return null;
                    return { id, x: node.position.x + node.width / 2, y: node.position.y };
                })
                .filter((c): c is { id: string; x: number; y: number } => c !== null);
            if (children.length === 0) continue;

            const familyY = familyNode.position.y;
            const trunkX = parents.reduce((s, p) => s + p.x, 0) / parents.length;
            const parentBottom = Math.max(...parents.map(p => p.y));
            const busY = parentBottom + (familyY - parentBottom) * 0.35;

            const childXs = children.map(c => c.x);
            const railMinX = Math.min(trunkX, ...childXs);
            const railMaxX = Math.max(trunkX, ...childXs);

            const parentOnPath = parents.filter(p => this.isLineage(p.id));
            const childOnPath = children.filter(c => this.isLineage(c.id));
            const onPath = parentOnPath.length > 0 && childOnPath.length > 0;
            const selectedIsParent = parents.some(p => p.id === this.selectedNodeId);

            // ── Base: orthogonal marriage bus + trunk + rail + child drops ──
            for (const p of parents) this.vline(graphics, p.x, p.y, busY, false);
            if (parents.length === 2) {
                this.hline(graphics, parents[0].x, parents[1].x, busY, false);
            }
            this.vline(graphics, trunkX, busY, familyY, false);
            this.hline(graphics, railMinX, railMaxX, familyY, false);
            for (const c of children) this.vline(graphics, c.x, familyY, c.y, false);

            // ── Highlight overlay: the lineage path through this union ──
            if (onPath || selectedIsParent) {
                highlightPass.push(() => {
                    // parent trunks: highlight the parents that are on the lineage,
                    // plus the selected node's spouses (to show the couple link)
                    // Highlight the trunk of every parent on the lineage; when the
                    // selected node is a parent here, highlight all co-parents too
                    // (they are its partners), so the link to a co-parent shows.
                    for (const p of parents) {
                        const hl = this.isLineage(p.id) || selectedIsParent;
                        if (hl) this.vline(graphics, p.x, p.y, busY, true);
                    }
                    // marriage bus links the couple — highlight when the union is on
                    // the path or the selected node is one of the parents
                    if (parents.length === 2 && (onPath || selectedIsParent)) {
                        this.hline(graphics, parents[0].x, parents[1].x, busY, true);
                    }
                    if (onPath) {
                        this.vline(graphics, trunkX, busY, familyY, true);
                        for (const c of childOnPath) {
                            this.hline(graphics, trunkX, c.x, familyY, true); // rail segment
                            this.vline(graphics, c.x, familyY, c.y, true);     // drop
                        }
                    }
                });
            }
        }

        for (const draw of highlightPass) draw();
    }

    private drawSpouseConnection(graphics: Graphics, connection: TreeConnection, layout: TreeLayout): void {
        const from = layout.nodes.get(connection.fromIds[0]);
        const to = layout.nodes.get(connection.toIds[0]);
        if (!from || !to) return;

        // Only skip spouse line if they have VISIBLE shared children
        // (if children are folded/hidden, we need the spouse line to show the relationship)
        const sharedChildren = from.childIds.filter(childId => to.childIds.includes(childId));
        const visibleSharedChildren = sharedChildren.filter(childId => {
            const childNode = layout.nodes.get(childId);
            return childNode?.isVisible;
        });
        if (visibleSharedChildren.length > 0) {
            return;
        }

        const y = from.position.y + from.height / 2;
        const x1 = from.position.x + from.width;
        const x2 = to.position.x;

        const hl = this.selectedNodeId === from.id || this.selectedNodeId === to.id;
        graphics.moveTo(x1, y);
        graphics.lineTo(x2, y);
        graphics.stroke({ width: hl ? 3 : 2, color: hl ? COLORS.connectionHighlight : COLORS.connectionLine });
    }

    private drawCoParentConnection(graphics: Graphics, connection: TreeConnection, layout: TreeLayout): void {
        const from = layout.nodes.get(connection.fromIds[0]);
        const to = layout.nodes.get(connection.toIds[0]);
        if (!from || !to) return;

        // Only skip line if they have VISIBLE shared children
        const sharedChildren = from.childIds.filter(childId => to.childIds.includes(childId));
        const visibleSharedChildren = sharedChildren.filter(childId => {
            const childNode = layout.nodes.get(childId);
            return childNode?.isVisible;
        });
        if (visibleSharedChildren.length > 0) {
            return;
        }

        const y = from.position.y + from.height / 2;
        const x1 = from.position.x + from.width;
        const x2 = to.position.x;

        // Draw dashed line for co-parents (visually distinct from spouse solid line)
        const hl = this.selectedNodeId === from.id || this.selectedNodeId === to.id;
        const dashLength = 6;
        const gapLength = 4;
        let currentX = x1;

        while (currentX < x2) {
            const endX = Math.min(currentX + dashLength, x2);
            graphics.moveTo(currentX, y);
            graphics.lineTo(endX, y);
            graphics.stroke({ width: hl ? 3 : 2, color: hl ? COLORS.connectionHighlight : COLORS.connectionLine });
            currentX = endX + gapLength;
        }
    }

    private drawParentChildConnection(graphics: Graphics, connection: TreeConnection, layout: TreeLayout): void {
        const parent = layout.nodes.get(connection.fromIds[0]);
        if (!parent) return;

        const parentBottomY = parent.position.y + parent.height;
        const parentCenterX = parent.position.x + parent.width / 2;

        for (const childId of connection.toIds) {
            const child = layout.nodes.get(childId);
            if (!child) continue;

            const childTopY = child.position.y;
            const childCenterX = child.position.x + child.width / 2;
            const midY = (parentBottomY + childTopY) / 2;

            const isHighlighted =
                (this.selectedNodeId === parent.id && this.highlightedChildIds.has(childId)) ||
                (this.selectedNodeId === childId && this.highlightedParentIds.has(parent.id));

            const lineColor = isHighlighted ? COLORS.connectionHighlight : COLORS.connectionLine;
            const lineWidth = isHighlighted ? 3 : 2;

            graphics.moveTo(parentCenterX, parentBottomY);
            graphics.lineTo(parentCenterX, midY);
            graphics.lineTo(childCenterX, midY);
            graphics.lineTo(childCenterX, childTopY);
            graphics.stroke({ width: lineWidth, color: lineColor });
        }
    }

    private renderNode(node: TreeNode, interactive = true): Container | null {
        if (!this.treeContainer) return null;

        const container = new Container();
        container.position.set(node.position.x, node.position.y);
        container.eventMode = interactive ? 'static' : 'none';
        if (interactive) container.cursor = 'pointer';

        // Render based on current LOD
        switch (this.currentLOD) {
            case 1:
                this.renderNodeLOD1(container, node);
                break;
            case 2:
                this.renderNodeLOD2(container, node);
                break;
            case 3:
            default:
                this.renderNodeLOD3(container, node);
                break;
        }

        if (interactive) {
            container.on('pointerdown', (event: FederatedPointerEvent) => {
                event.stopPropagation();
                this.options.onNodeClick?.(node.id);
            });
        }

        this.treeContainer.addChild(container);
        this.nodeSprites.set(node.id, container);
        return container;
    }

    private renderBatchedLOD1Nodes(nodes: TreeNode[]): void {
        if (!this.treeContainer || !this.layout) return;

        const graphics = new Graphics();
        for (const node of nodes) {
            graphics.roundRect(node.position.x, node.position.y, node.width, node.height, 2);
            graphics.fill(getNodeColor(node.person.gender));

            if (node.id === this.selectedNodeId) {
                graphics.roundRect(node.position.x, node.position.y, node.width, node.height, 2);
                graphics.stroke({ width: 2, color: COLORS.nodeSelected });
            } else if (this.highlightedParentIds.has(node.id)) {
                graphics.roundRect(node.position.x, node.position.y, node.width, node.height, 2);
                graphics.stroke({ width: 2, color: COLORS.nodeParent });
            } else if (this.highlightedChildIds.has(node.id)) {
                graphics.roundRect(node.position.x, node.position.y, node.width, node.height, 2);
                graphics.stroke({ width: 2, color: COLORS.nodeChild });
            }
        }

        graphics.eventMode = 'static';
        graphics.cursor = 'pointer';
        graphics.hitArea = new Rectangle(
            this.layout.bounds.minX,
            this.layout.bounds.minY,
            this.layout.bounds.width,
            this.layout.bounds.height
        );
        graphics.on('pointerdown', (event: FederatedPointerEvent) => {
            const point = this.treeContainer?.toLocal(event.global);
            if (!point) return;

            const node = this.findNodeAt(point.x, point.y);
            if (node) this.options.onNodeClick?.(node.id);
        });

        this.treeContainer.addChild(graphics);
    }

    private renderNodeLOD1(container: Container, node: TreeNode): void {
        // Simple colored rectangle at LOD 1
        const bg = new Graphics();
        const color = getNodeColor(node.person.gender);
        bg.roundRect(0, 0, node.width, node.height, 2);
        bg.fill(color);

        if (node.id === this.selectedNodeId) {
            bg.roundRect(0, 0, node.width, node.height, 2);
            bg.stroke({ width: 2, color: COLORS.nodeSelected });
        } else if (this.highlightedParentIds.has(node.id)) {
            bg.roundRect(0, 0, node.width, node.height, 2);
            bg.stroke({ width: 2, color: COLORS.nodeParent });
        } else if (this.highlightedChildIds.has(node.id)) {
            bg.roundRect(0, 0, node.width, node.height, 2);
            bg.stroke({ width: 2, color: COLORS.nodeChild });
        }

        container.addChild(bg);
    }

    private renderNodeLOD2(container: Container, node: TreeNode): void {
        // Medium detail - name + years
        const lodConfig = LOD_CONFIGS[2];
        const bg = new Graphics();
        const color = getNodeColor(node.person.gender);
        bg.roundRect(0, 0, node.width, node.height, 4);
        bg.fill(color);

        if (node.id === this.selectedNodeId) {
            bg.roundRect(0, 0, node.width, node.height, 4);
            bg.stroke({ width: 2, color: COLORS.nodeSelected });
        } else if (this.highlightedParentIds.has(node.id)) {
            bg.roundRect(0, 0, node.width, node.height, 4);
            bg.stroke({ width: 2, color: COLORS.nodeParent });
        } else if (this.highlightedChildIds.has(node.id)) {
            bg.roundRect(0, 0, node.width, node.height, 4);
            bg.stroke({ width: 2, color: COLORS.nodeChild });
        }

        container.addChild(bg);

        // Truncated name
        let displayName = this.formatName(node.person.firstName, node.person.lastName);
        if (lodConfig.truncateName && displayName.length > lodConfig.truncateName) {
            displayName = displayName.substring(0, lodConfig.truncateName - 1) + '…';
        }
        const nameStyle = new TextStyle({
            fontFamily: 'Inter, sans-serif',
            fontSize: 10,
            fontWeight: '600',
            fill: COLORS.textPrimary
        });
        const nameText = new Text({ text: displayName, style: nameStyle });
        nameText.position.set(4, 4);
        container.addChild(nameText);

        // Birth year only
        const birthYear = node.person.birthDate ? new Date(node.person.birthDate).getFullYear() : null;
        if (birthYear) {
            const yearsStyle = new TextStyle({
                fontFamily: 'Inter, sans-serif',
                fontSize: 9,
                fill: COLORS.textSecondary
            });
            const yearsText = new Text({ text: String(birthYear), style: yearsStyle });
            yearsText.position.set(4, node.height - 14);
            container.addChild(yearsText);
        }
    }

    private renderNodeLOD3(container: Container, node: TreeNode): void {
        // Full detail with photo
        const lodConfig = LOD_CONFIGS[3];
        const bg = new Graphics();
        const color = getNodeColor(node.person.gender);
        bg.roundRect(0, 0, node.width, node.height, 8);
        bg.fill(color);

        if (node.id === this.selectedNodeId) {
            bg.roundRect(0, 0, node.width, node.height, 8);
            bg.stroke({ width: 3, color: COLORS.nodeSelected });
        } else if (this.highlightedParentIds.has(node.id)) {
            bg.roundRect(0, 0, node.width, node.height, 8);
            bg.stroke({ width: 3, color: COLORS.nodeParent });
        } else if (this.highlightedChildIds.has(node.id)) {
            bg.roundRect(0, 0, node.width, node.height, 8);
            bg.stroke({ width: 3, color: COLORS.nodeChild });
        }

        container.addChild(bg);

        // Photo or avatar
        const photoSize = 40;
        const photoX = 8;
        const photoY = 8;

        if (lodConfig.showPhoto) {
            const photoContainer = new Container();
            photoContainer.position.set(photoX, photoY);
            container.addChild(photoContainer);
            this.photoContainers.set(node.person.id, photoContainer);

            if (node.person.primaryPhotoUrl) {
                this.renderPhoto(photoContainer, node.person, 0, 0, photoSize);
            } else {
                this.renderPlaceholderAvatar(photoContainer, node.person, 0, 0, photoSize);
            }
        }

        // Text positioning (shifted right if photo shown)
        const textX = lodConfig.showPhoto ? photoX + photoSize + 8 : 8;
        const textWidth = node.width - textX - 8;

        // Name
        const nameY = 10;
        const displayName = this.formatName(node.person.firstName, node.person.lastName);
        const nameStyle = new TextStyle({
            fontFamily: 'Inter, sans-serif',
            fontSize: 13,
            fontWeight: '600',
            fill: COLORS.textPrimary,
            wordWrap: true,
            wordWrapWidth: textWidth
        });
        const nameText = new Text({ text: displayName, style: nameStyle });
        nameText.position.set(textX, nameY);
        container.addChild(nameText);

        // Years - positioned below name text
        const years = this.formatYears(node.person.birthDate, node.person.deathDate);
        if (years) {
            const yearsY = nameY + nameText.height + 2;
            const yearsStyle = new TextStyle({
                fontFamily: 'Inter, sans-serif',
                fontSize: 11,
                fill: COLORS.textSecondary
            });
            const yearsText = new Text({ text: years, style: yearsStyle });
            yearsText.position.set(textX, yearsY);
            container.addChild(yearsText);
        }

        if (node.showFoldControls) {
            this.renderFoldIndicators(container, node);
        }
    }

    private renderPhoto(container: Container, person: PersonModel, x: number, y: number, size: number): void {
        if (!person.primaryPhotoUrl || this.isDestroyed) return;

        // Check if texture is already loaded
        const cachedTexture = this.photoTextures.get(person.id);
        if (cachedTexture) {
            // Texture is already loaded, render it
            this.renderPhotoSprite(container, cachedTexture, x, y, size);
            return;
        }

        // Show placeholder while loading
        this.renderPlaceholderAvatar(container, person, x, y, size);

        // Load texture asynchronously
        const photoUrl = person.primaryPhotoUrl;
        const personId = person.id;
        let loadPromise: Promise<void>;
        loadPromise = Assets.load<Texture>(photoUrl).then((texture) => {
            this.photoAssetUrls.add(photoUrl);
            if (this.isDestroyed) return;

            this.photoTextures.set(personId, texture);
            // Targeted update: only update this node's photo container
            const photoContainer = this.photoContainers.get(personId);
            if (photoContainer && this.currentLOD === 3) {
                photoContainer.removeChildren();
                this.renderPhotoSprite(photoContainer, texture, 0, 0, size);
            }
        }).catch(() => {
            // Failed to load, placeholder remains
        }).finally(() => {
            this.pendingPhotoLoads.delete(loadPromise);
        });
        this.pendingPhotoLoads.add(loadPromise);
    }

    private renderPhotoSprite(container: Container, texture: Texture, x: number, y: number, size: number): void {
        // Create rounded rectangle mask
        const mask = new Graphics();
        mask.roundRect(x, y, size, size, 4);
        mask.fill(0xffffff);
        container.addChild(mask);

        // Create sprite with "cover" behavior (fill rectangle, maintain aspect ratio)
        const sprite = new Sprite(texture);
        const textureWidth = texture.width;
        const textureHeight = texture.height;

        if (textureWidth > 0 && textureHeight > 0) {
            const aspectRatio = textureWidth / textureHeight;

            if (aspectRatio > 1) {
                // Wider than tall - fit height, crop width
                sprite.height = size;
                sprite.width = size * aspectRatio;
                sprite.position.set(x - (sprite.width - size) / 2, y);
            } else {
                // Taller than wide - fit width, crop height
                sprite.width = size;
                sprite.height = size / aspectRatio;
                sprite.position.set(x, y - (sprite.height - size) / 2);
            }
        } else {
            // Fallback if texture dimensions not available
            sprite.width = size;
            sprite.height = size;
            sprite.position.set(x, y);
        }

        sprite.mask = mask;
        container.addChild(sprite);
    }

    private renderPlaceholderAvatar(container: Container, person: PersonModel, x: number, y: number, size: number): void {
        // Background rounded rectangle
        const avatarBg = new Graphics();
        const color = getNodeColor(person.gender);
        avatarBg.roundRect(x, y, size, size, 4);
        avatarBg.fill(color);
        avatarBg.stroke({ width: 2, color: 0xffffff });
        container.addChild(avatarBg);

        // Initials
        const initials = this.getInitials(person.firstName, person.lastName);
        const initialsStyle = new TextStyle({
            fontFamily: 'Inter, sans-serif',
            fontSize: size * 0.35,
            fontWeight: '600',
            fill: 0xffffff
        });
        const initialsText = new Text({ text: initials, style: initialsStyle });
        initialsText.anchor.set(0.5);
        initialsText.position.set(x + size / 2, y + size / 2);
        container.addChild(initialsText);
    }

    private getInitials(firstName: string | null, lastName: string | null): string {
        const first = firstName?.[0] ?? '';
        const last = lastName?.[0] ?? '';
        return (first + last).toUpperCase() || '?';
    }

    private renderFoldIndicators(container: Container, node: TreeNode): void {
        const indicatorWidth = 32;
        const gap = 2;
        const totalWidth = node.foldGroups.length * indicatorWidth + (node.foldGroups.length - 1) * gap;
        const startX = (node.width - totalWidth) / 2;

        node.foldGroups.forEach((group, index) => {
            const indicator = new Container();
            indicator.position.set(startX + index * (indicatorWidth + gap), node.height - 24);
            indicator.eventMode = 'static';
            indicator.cursor = 'pointer';

            const hitArea = new Graphics();
            hitArea.rect(0, 0, indicatorWidth, 22);
            hitArea.fill(0x000000);
            hitArea.alpha = 0.01;
            indicator.addChild(hitArea);

            const bg = new Graphics();
            bg.roundRect(2, 2, 32, 18, 4);
            bg.fill(0x000000);
            bg.alpha = 0.3;
            indicator.addChild(bg);

            const triangle = new Graphics();
            if (!group.isExpanded) {
                triangle.moveTo(6, 7);
                triangle.lineTo(14, 11);
                triangle.lineTo(6, 15);
                triangle.closePath();
            } else {
                triangle.moveTo(6, 8);
                triangle.lineTo(14, 8);
                triangle.lineTo(10, 14);
                triangle.closePath();
            }
            triangle.fill(0xffffff);
            indicator.addChild(triangle);

            const countText = group.childCount > 99 ? '99+' : String(group.childCount);
            const countStyle = new TextStyle({
                fontFamily: 'Inter, sans-serif',
                fontSize: 10,
                fontWeight: '600',
                fill: 0xffffff
            });
            const countLabel = new Text({ text: countText, style: countStyle });
            countLabel.position.set(16, 5);
            indicator.addChild(countLabel);

            indicator.on('pointerdown', (event: FederatedPointerEvent) => {
                event.stopPropagation();
                this.options.onFoldToggle?.(group.id);
            });

            container.addChild(indicator);
        });
    }

    private formatName(firstName: string | null, lastName: string | null): string {
        if (!firstName && !lastName) return t('unknownPerson');
        return [firstName, lastName].filter(Boolean).join(' ');
    }

    private formatYears(birthDate: string | null, deathDate: string | null): string | null {
        const birthYear = birthDate ? new Date(birthDate).getFullYear() : null;
        const deathYear = deathDate ? new Date(deathDate).getFullYear() : null;

        if (!birthYear && !deathYear) return null;
        if (birthYear && deathYear) return `${birthYear} - ${deathYear}`;
        if (birthYear) return `${t('born')} ${birthYear}`;
        return `${deathYear}`;
    }

    updateSelection(nodeId: string | null): void {
        this.selectedNodeId = nodeId;
        this.highlightedParentIds.clear();
        this.highlightedChildIds.clear();

        if (nodeId && this.layout) {
            const selectedNode = this.layout.nodes.get(nodeId);
            if (selectedNode) {
                // Direct relatives only: immediate parents, children and spouses.
                const addVisible = (ids: string[], out: Set<string>) => {
                    for (const id of ids) {
                        if (this.layout!.nodes.get(id)?.isVisible) out.add(id);
                    }
                };
                addVisible(selectedNode.parentIds, this.highlightedParentIds);
                addVisible(selectedNode.childIds, this.highlightedChildIds);
            }
        }

        if (this.layout) {
            this.renderVisibleContent();
        }
    }

    /** True when an id is the selection or one of its direct highlighted relatives. */
    private isLineage(id: string): boolean {
        return id === this.selectedNodeId
            || this.highlightedParentIds.has(id)
            || this.highlightedChildIds.has(id);
    }

    updateViewport(viewport: Viewport): void {
        if (!this.treeContainer) return;

        this.viewport = viewport;
        this.applyViewport(viewport);

        if (this.layout && !this.isViewportCovered(viewport)) {
            this.renderVisibleContent();
        }
    }

    private applyViewport(viewport: Viewport): void {
        if (!this.treeContainer) return;

        this.treeContainer.position.set(
            viewport.width / 2 + viewport.x,
            viewport.height / 2 + viewport.y
        );
        this.treeContainer.scale.set(viewport.zoom);
    }

    resize(width: number, height: number): void {
        if (!this.app) return;
        this.app.renderer.resize(width, height);
    }

    async destroy(): Promise<void> {
        if (this.isDestroyed) return;
        this.isDestroyed = true;

        if (this.transitionAnimationFrameId !== null) {
            cancelAnimationFrame(this.transitionAnimationFrameId);
            this.transitionAnimationFrameId = null;
        }

        this.photoTextures.clear();

        this.app?.destroy(true, { children: true, texture: false });
        this.app = null;
        this.treeContainer = null;
        this.nodeSprites.clear();
        this.spatialCells.clear();
        this.spatialNodes = [];
        this.renderCoverage = null;

        await Promise.all(this.pendingPhotoLoads);
        await Promise.all([...this.photoAssetUrls].map((url) => Assets.unload(url)));
        this.photoAssetUrls.clear();
    }
}
