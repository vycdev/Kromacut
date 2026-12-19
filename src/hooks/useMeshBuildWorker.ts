/**
 * The 3D view's mesh worker client, created on first use and closed on unmount. Null where
 * Web Workers are unavailable, so the view builds on the page instead.
 */
import { useEffect, useState } from 'react';
import { createMeshBuildClient, type MeshBuildClient } from '../lib/meshBuildClient';

const createMeshWorker = () =>
    new Worker(new URL('../workers/meshBuild.worker.ts', import.meta.url), { type: 'module' });

export function useMeshBuildWorker(): MeshBuildClient | null {
    const [client] = useState<MeshBuildClient | null>(() =>
        typeof Worker === 'undefined' ? null : createMeshBuildClient(createMeshWorker)
    );
    useEffect(() => () => client?.dispose(), [client]);
    return client;
}
