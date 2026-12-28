/** Web Worker that finds the wireframe edges of one mesh at a time. */
import { findFeatureEdges, type FeatureEdgeMesh } from '../lib/featureEdges.ts';

export type FeatureEdgeWorkerRequest = FeatureEdgeMesh & { id: number };

export interface FeatureEdgeWorkerResponse {
    id: number;
    edges: Float32Array;
}

// An error is left to end the worker: whatever went wrong, the page then finds the edges itself.
self.onmessage = ({ data }: MessageEvent<FeatureEdgeWorkerRequest>) => {
    const response: FeatureEdgeWorkerResponse = { id: data.id, edges: findFeatureEdges(data) };
    self.postMessage(response, { transfer: [response.edges.buffer] });
};
