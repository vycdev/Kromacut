/**
 * Tells end-to-end tests how each 3D build went, when a test page asks for it by setting
 * `window.__KROMACUT_E2E`.
 */
import * as THREE from 'three';
import type { SmoothMeshingStrength } from '../types';
import type { ModelLayerBuildMetrics } from './modelBuild';

export interface E2EBuildMetrics {
    status: 'building' | 'complete' | 'failed';
    error?: string;
    startedAt?: number;
    completedAt?: number;
    elapsedMs?: number;
    imageWidth?: number;
    imageHeight?: number;
    cropWidth?: number;
    cropHeight?: number;
    meshCount?: number;
    visibleMeshCount?: number;
    vertexCount?: number;
    triangleCount?: number;
    layerMetrics?: ModelLayerBuildMetrics[];
    dimensions?: {
        width: number;
        height: number;
        depth: number;
    };
    settings?: {
        pixelSize: number;
        layerHeight: number;
        slicerFirstLayerHeight: number;
        smoothMeshingStrength: SmoothMeshingStrength;
        autoPaintEnabled: boolean;
        enhancedColorMatch: boolean;
        heightDithering: boolean;
        flatPaint?: boolean;
        flatPaintFaceUp?: boolean;
        regionStacks?: boolean;
    };
}

declare global {
    interface Window {
        __KROMACUT_E2E?: {
            lastBuild?: E2EBuildMetrics;
            buildHistory?: E2EBuildMetrics[];
        };
    }
}

export function updateE2EBuild(metrics: E2EBuildMetrics) {
    if (typeof window === 'undefined' || !window.__KROMACUT_E2E) return;
    const next =
        metrics.status === 'building'
            ? metrics
            : { ...(window.__KROMACUT_E2E.lastBuild ?? {}), ...metrics };
    window.__KROMACUT_E2E.lastBuild = next;
    if (metrics.status === 'complete') {
        window.__KROMACUT_E2E.buildHistory = [...(window.__KROMACUT_E2E.buildHistory ?? []), next];
    }
}

export function collectMeshStats(root: THREE.Object3D) {
    let meshCount = 0;
    let visibleMeshCount = 0;
    let vertexCount = 0;
    let triangleCount = 0;

    root.traverse((child) => {
        if (!(child instanceof THREE.Mesh)) return;

        meshCount++;
        if (child.visible) visibleMeshCount++;

        const geometry = child.geometry;
        const position = geometry.getAttribute('position');
        const index = geometry.getIndex();
        vertexCount += position?.count ?? 0;
        triangleCount += index ? index.count / 3 : (position?.count ?? 0) / 3;
    });

    return { meshCount, visibleMeshCount, vertexCount, triangleCount };
}
