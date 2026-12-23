/**
 * Web Worker that draws the picture a build prints and compares it with the 2D image, so a plan
 * can be shown without building its model or blocking the page.
 */
import {
    renderBuiltPicture,
    summarizeBuiltPicture,
    type BuiltPictureSummary,
} from '../lib/builtPicture';
import type { ModelBuildImage, ModelBuildSettings } from '../lib/modelBuild';
import { workerErrorFields } from '../lib/messageError.ts';
import type { MessageCode } from '../types';

export interface BuiltPictureWorkerRequest {
    id: number;
    /** The pixels the model is built from. */
    image: ModelBuildImage;
    /** Without the filler, which holds a function and never shows. */
    settings: Omit<ModelBuildSettings, 'filler'>;
    /** The 2D image the build is judged against. */
    reference: ModelBuildImage;
}

export interface BuiltPictureResult {
    picture: ModelBuildImage;
    summary: BuiltPictureSummary;
}

export interface BuiltPictureWorkerResponse {
    id: number;
    result?: BuiltPictureResult;
    error?: string;
    /** The catalog code of `error`, when it has one. */
    errorCode?: MessageCode;
}

self.onmessage = async (event: MessageEvent<BuiltPictureWorkerRequest>) => {
    const { id, image, settings, reference } = event.data;
    try {
        const picture = await renderBuiltPicture(image, settings);
        const summary = summarizeBuiltPicture(reference, picture);
        const response: BuiltPictureWorkerResponse = { id, result: { picture, summary } };
        self.postMessage(response, { transfer: [picture.data.buffer] });
    } catch (error) {
        const response: BuiltPictureWorkerResponse = { id, ...workerErrorFields(error) };
        self.postMessage(response);
    }
};
