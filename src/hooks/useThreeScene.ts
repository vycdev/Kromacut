import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
    createCameraApproach,
    currentCameraView,
    framePerspectiveCamera,
    keepCameraOutsideBounds,
    matchOrthographicToPerspective,
    withWholeDepth,
    orthographicFromPerspective,
    PREVIEW_CAMERA_UP,
    refitCameraToAspect,
    sameView,
    syncPerspectiveFromOrthographic,
    type CameraView,
} from '../lib/cameraProjection.ts';
import { CAMERA_GLIDE_MS, createCameraGlide, readCameraPose } from '../lib/cameraGlide.ts';
import { createPrintBed, PRINT_BED_NAME } from '../lib/printBed.ts';
import type { PrinterBed } from '../lib/printerBed.ts';
import type { PictureOptions } from '../lib/pictureOptions.ts';
import { createModelPicker, type ModelSpot, type PanePlace } from '../lib/previewPick.ts';
import { renderStretched, stretchBounds } from '../lib/reliefScale.ts';

/** How much of what was in view a double-click leaves, and how long it takes to get there. */
const APPROACH = { scale: 0.4, ms: 300 };

/** The app's `--canvas` colour behind the model. */
const canvasColor = (dark: boolean) => (dark ? 0x0b0c0d : 0xeceff3);

/** Drawing buffer pixels per CSS pixel; more than double costs a lot and shows little. */
const screenPixelRatio = () => Math.min(window.devicePixelRatio || 1, 2);

/** Double resolution stops here: larger drawing buffers can run a graphics card out of memory. */
const MAX_PICTURE_SIDE = 8192;

/** Draws the scene with the print as tall as the preview shows it. */
function renderScene(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    reliefScale: number
) {
    // The model, and its wireframe while that shows.
    const groups = scene.children.filter((child) => child instanceof THREE.Group);
    withWholeDepth(camera, () =>
        renderStretched(groups, reliefScale, () => renderer.render(scene, camera))
    );
}

/** Where a point of the window is in the 3D pane. */
function placeInPane(renderer: THREE.WebGLRenderer, clientX: number, clientY: number): PanePlace {
    const pane = renderer.domElement.getBoundingClientRect();
    return {
        x: clientX - pane.left,
        y: clientY - pane.top,
        width: pane.width,
        height: pane.height,
    };
}

export function useThreeScene(
    mountRef: React.RefObject<HTMLDivElement | null>,
    setIsBuilding: (v: boolean) => void,
    discardModel: (group: THREE.Group) => void,
    active = true,
    /** The user's print bed, or null for a grid that follows the model. */
    printerBed: PrinterBed | null = null
) {
    const rafRef = useRef<number | null>(null);
    const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
    const sceneRef = useRef<THREE.Scene | null>(null);
    const cameraRef = useRef<THREE.PerspectiveCamera | THREE.OrthographicCamera | null>(null);
    const perspCameraRef = useRef<THREE.PerspectiveCamera | null>(null);
    const controlsRef = useRef<OrbitControls | null>(null);
    const modelGroupRef = useRef<THREE.Group | null>(null);
    // Original model bounds, set when framed; the constraint adds its keep-out margin.
    const cameraBoundsRef = useRef<THREE.Box3 | null>(null);
    /** The built model's true bounds; the camera's are stretched by the relief scale. */
    const modelBoundsRef = useRef<THREE.Box3 | null>(null);
    const reliefScaleRef = useRef(1);
    const [sceneReady, setSceneReady] = useState(false);
    /** The preview cannot draw: WebGL did not start, or the browser took its context away. */
    const [previewFailure, setPreviewFailure] = useState<'unavailable' | 'lost' | null>(null);
    /** The quick view the camera shows, or null once it was turned by hand. */
    const [cameraView, setCameraView] = useState<CameraView | null>('tilted');
    // The view chosen last, which Fit returns to.
    const chosenViewRef = useRef<CameraView>('tilted');
    /** Called after a frame that moved the camera or changed the pane's size. */
    const onViewChangeRef = useRef<(() => void) | null>(null);
    const activeRef = useRef(active);
    activeRef.current = active;

    const requestRenderRef = useRef<(() => void) | null>(null);
    const switchCameraRef = useRef<((isOrtho: boolean) => void) | null>(null);
    const frameModelRef = useRef<((model: THREE.Box3, view: CameraView) => void) | null>(null);
    const glideToRef = useRef<((model: THREE.Box3, view: CameraView) => void) | null>(null);
    const printerBedRef = useRef(printerBed);
    const placeBedRef = useRef<(() => void) | null>(null);
    const requestRender = useCallback(() => requestRenderRef.current?.(), []);
    useEffect(() => {
        printerBedRef.current = printerBed;
        placeBedRef.current?.();
        requestRenderRef.current?.();
    }, [printerBed]);
    const switchCamera = useCallback((isOrtho: boolean) => switchCameraRef.current?.(isOrtho), []);
    const showView = useCallback((view: CameraView) => {
        const model = cameraBoundsRef.current;
        if (!model) return;
        chosenViewRef.current = view;
        glideToRef.current?.(model, view);
        requestRenderRef.current?.();
    }, []);
    /** Shows a newly built model in its first view. */
    const frameModel = useCallback((model: THREE.Box3) => {
        chosenViewRef.current = 'tilted';
        modelBoundsRef.current = model.clone();
        frameModelRef.current?.(stretchBounds(model, reliefScaleRef.current), 'tilted');
    }, []);
    /** Shows the print `scale` times as tall, from where the camera is. */
    const setReliefScale = useCallback((scale: number) => {
        reliefScaleRef.current = scale;
        if (cameraBoundsRef.current && modelBoundsRef.current)
            cameraBoundsRef.current = stretchBounds(modelBoundsRef.current, scale);
        requestRenderRef.current?.();
        onViewChangeRef.current?.();
    }, []);
    /** Fits the model again, in the view chosen last. */
    const fitView = useCallback(() => showView(chosenViewRef.current), [showView]);
    const fitViewRef = useRef(fitView);
    fitViewRef.current = fitView;
    /** The 3D view as it is on screen, without the controls over it. */
    const capturePicture = useCallback(
        (options: Pick<PictureOptions, 'transparent' | 'bed' | 'double'>) => {
            const renderer = rendererRef.current;
            const scene = sceneRef.current;
            const bed = scene?.getObjectByName(PRINT_BED_NAME);
            if (!renderer || !scene || !bed || renderer.getContext().isContextLost()) return null;
            const canvas = renderer.domElement;
            const picture = document.createElement('canvas');
            const context = picture.getContext('2d');
            if (!context) return null;
            requestRenderRef.current?.();
            const { background } = scene;
            const pixelRatio = renderer.getPixelRatio();
            try {
                if (options.transparent) scene.background = null;
                if (!options.bed) bed.visible = false;
                if (options.double) {
                    const longest = Math.max(canvas.width, canvas.height);
                    const scale = Math.max(1, Math.min(2, MAX_PICTURE_SIDE / longest));
                    renderer.setPixelRatio(pixelRatio * scale);
                }
                picture.width = canvas.width;
                picture.height = canvas.height;
                // The drawing buffer lasts only until the browser shows the frame, so copy it
                // right away.
                renderScene(renderer, scene, cameraRef.current!, reliefScaleRef.current);
                context.drawImage(canvas, 0, 0);
            } finally {
                scene.background = background;
                if (options.double) renderer.setPixelRatio(pixelRatio);
                requestRenderRef.current?.();
            }
            return picture;
        },
        []
    );

    const pickerRef = useRef<ReturnType<typeof createModelPicker> | null>(null);
    /** The spot of the model at a point of the window, or null beside it. */
    const pickSpot = useCallback(
        async (clientX: number, clientY: number): Promise<ModelSpot | null> => {
            const renderer = rendererRef.current;
            const camera = cameraRef.current;
            const top = modelBoundsRef.current?.max.z;
            if (!renderer || !camera || !top || !pickerRef.current) return null;
            const place = placeInPane(renderer, clientX, clientY);
            return pickerRef.current.pick(camera, top, reliefScaleRef.current, place);
        },
        []
    );

    useEffect(() => {
        const el = mountRef.current;
        if (!el) return;
        let cancelled = false;
        let firstFrame: number | null = null;
        let secondFrame: number | null = null;
        let disposeScene: (() => void) | undefined;

        setSceneReady(false);
        firstFrame = window.requestAnimationFrame(() => {
            secondFrame = window.requestAnimationFrame(() => {
                if (cancelled) return;
                let renderer: THREE.WebGLRenderer;
                try {
                    // The scene paints its own background; alpha is for pictures without one.
                    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
                } catch (error) {
                    // Disabled WebGL or hardware acceleration; nothing can be drawn or built here.
                    console.error('[useThreeScene] WebGL could not start', error);
                    setPreviewFailure('unavailable');
                    setIsBuilding(false);
                    return;
                }
                setPreviewFailure(null);
                const onContextLost = (event: Event) => {
                    event.preventDefault();
                    setPreviewFailure('lost');
                };
                const onContextRestored = () => {
                    setPreviewFailure(null);
                    requestRenderRef.current?.();
                };
                renderer.domElement.addEventListener('webglcontextlost', onContextLost);
                renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);
                renderer.setPixelRatio(screenPixelRatio());
                renderer.setSize(el.clientWidth, el.clientHeight);
                renderer.toneMapping = THREE.ACESFilmicToneMapping;
                renderer.toneMappingExposure = 1.28;
                renderer.outputColorSpace = THREE.SRGBColorSpace;
                el.appendChild(renderer.domElement);
                rendererRef.current = renderer;

                const scene = new THREE.Scene();
                // Set background based on current theme
                const isDarkMode = document.documentElement.classList.contains('dark');
                scene.background = new THREE.Color(canvasColor(isDarkMode));
                sceneRef.current = scene;
                const bed = createPrintBed(isDarkMode);
                scene.add(bed.object);

                const camera = new THREE.PerspectiveCamera(
                    45,
                    el.clientWidth / el.clientHeight,
                    0.1,
                    1000
                );
                // Before OrbitControls, which reads the axis to turn around only once.
                camera.up.copy(PREVIEW_CAMERA_UP);
                camera.position.set(0, -0.9, 1.8);
                perspCameraRef.current = camera;
                cameraRef.current = camera;

                const controls = new OrbitControls(camera, renderer.domElement);
                controls.enableDamping = true;
                controls.dampingFactor = 0.08;
                controlsRef.current = controls;

                // Balanced preview lights. Mesh geometry/export data is untouched; directional
                // fill keeps dark faces readable without bleaching saturated filament colors.
                const ambient = new THREE.AmbientLight(0xffffff, 0.18);
                scene.add(ambient);

                const hemiLight = new THREE.HemisphereLight(0xffffff, 0x657080, 0.85);
                scene.add(hemiLight);

                const key = new THREE.DirectionalLight(0xffffff, 1.55);
                key.position.set(2, 3, 2);
                scene.add(key);

                const fill = new THREE.DirectionalLight(0xe6efff, 0.75);
                fill.position.set(-3, 2.2, 2.5);
                scene.add(fill);

                const rim = new THREE.DirectionalLight(0xffffff, 0.25);
                rim.position.set(0, 3, -4);
                scene.add(rim);

                // Shines straight up, so it reaches only the underside and makes it as bright as
                // the top.
                const under = new THREE.DirectionalLight(0xffffff, 0.92);
                under.position.set(0, 0, -1);
                scene.add(under);

                // Container for the model parts
                const modelGroup = new THREE.Group();
                scene.add(modelGroup);
                modelGroupRef.current = modelGroup;
                const picker = createModelPicker(renderer, scene, modelGroup);
                pickerRef.current = picker;

                try {
                    (
                        window as unknown as { __KROMACUT_LAST_MESH?: THREE.Object3D }
                    ).__KROMACUT_LAST_MESH = modelGroup;
                } catch {
                    /* no-op */
                }

                // Applies OrbitControls input, then pushes the camera back out if it moved into the model.
                const updateControls = () => {
                    const ctrl = controlsRef.current;
                    const cam = cameraRef.current;
                    const persp = perspCameraRef.current;
                    if (!ctrl || !cam || !persp) return;
                    ctrl.update();
                    const bounds = cameraBoundsRef.current;
                    if (!bounds || modelGroup.children.length === 0) return;
                    keepCameraOutsideBounds(cam, ctrl.target, bounds, persp.fov);
                };

                // The camera on its way to a quick view, or closer to a double-clicked spot, which
                // keeps the view. A new move starts from where the one before it was.
                let move: {
                    view: CameraView | null;
                    ms: number;
                    startedAt: number;
                    show: (progress: number) => void;
                } | null = null;
                const stepMove = (finish = false) => {
                    if (!move) return;
                    const progress = finish ? 1 : (performance.now() - move.startedAt) / move.ms;
                    move.show(Math.min(1, progress));
                    if (progress >= 1) move = null;
                };
                // Double-clicks so far, to tell when one is outdated before its spot is found.
                let approachAsked = 0;
                const dropMove = () => {
                    move = null;
                    approachAsked++;
                };
                // Turning, panning or zooming by hand takes over from where the camera is.
                controls.addEventListener('start', () => {
                    dropMove();
                    // The view it was on its way to is no longer the chosen one.
                    requestRender();
                });
                // A double-click on the model moves closer to that spot; one beside it fits the
                // model again.
                const onDoubleClick = async (event: MouseEvent) => {
                    const cam = cameraRef.current;
                    if (!cam || !controls.enabled || !cameraBoundsRef.current) return;
                    const asked = ++approachAsked;
                    const place = placeInPane(renderer, event.clientX, event.clientY);
                    const point = await picker
                        .pickPoint(cam, reliefScaleRef.current, place)
                        .catch(() => undefined);
                    // Turned by hand, sent to a view or rebuilt before the answer came.
                    if (point === undefined || asked !== approachAsked) return;
                    if (!point) {
                        fitViewRef.current();
                        return;
                    }
                    const approach = createCameraApproach(
                        cam,
                        controls.target,
                        point,
                        APPROACH.scale
                    );
                    move = {
                        view: null,
                        ms: APPROACH.ms,
                        startedAt: performance.now(),
                        show: (progress) => approach(progress * (2 - progress)),
                    };
                    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches)
                        stepMove(true);
                };
                renderer.domElement.addEventListener('dblclick', onDoubleClick);

                const shownCamera = new THREE.Matrix4();
                const cameraMatrix = new THREE.Matrix4();
                /** Parts shown at the last drawn frame. Builds add theirs without asking for one. */
                let shownParts = -1;
                const countParts = () =>
                    scene.children.reduce(
                        (count, child) =>
                            count + (child instanceof THREE.Group ? child.children.length : 0),
                        scene.children.length
                    );
                const readCamera = (camera: THREE.Camera) => {
                    camera.updateMatrixWorld();
                    return cameraMatrix.multiplyMatrices(
                        camera.projectionMatrix,
                        camera.matrixWorldInverse
                    );
                };
                const draw = () => {
                    if (!rendererRef.current || !sceneRef.current || !cameraRef.current) return;
                    if (cameraBoundsRef.current)
                        setCameraView(
                            move?.view ?? currentCameraView(cameraRef.current, controls.target)
                        );
                    bed.object.visible =
                        cameraBoundsRef.current !== null &&
                        modelGroup.children.length > 0 &&
                        // Seen from below, the grid would cover the print's face.
                        cameraRef.current.position.z > cameraBoundsRef.current.min.z;
                    renderScene(
                        rendererRef.current,
                        sceneRef.current,
                        cameraRef.current,
                        reliefScaleRef.current
                    );
                    shownParts = countParts();
                    if (sameView(readCamera(cameraRef.current), shownCamera)) return;
                    shownCamera.copy(cameraMatrix);
                    onViewChangeRef.current?.();
                };
                const requestRender = () => {
                    if (!rendererRef.current || !sceneRef.current || !cameraRef.current) return;
                    stepMove();
                    updateControls();
                    draw();
                };
                requestRenderRef.current = requestRender;

                // The aspect ratio the current view was framed or refitted for.
                let paneAspect = el.clientWidth / el.clientHeight;

                const switchCamera = (isOrtho: boolean) => {
                    const cam = cameraRef.current;
                    const persp = perspCameraRef.current;
                    const ctrl = controlsRef.current;
                    if (!cam || !persp || !ctrl) return;

                    stepMove(true);
                    dropMove();
                    if (isOrtho && cam instanceof THREE.PerspectiveCamera) {
                        const ortho = orthographicFromPerspective(cam, ctrl.target, paneAspect);
                        cameraRef.current = ortho;
                        ctrl.object = ortho as unknown as THREE.Camera;
                    } else if (!isOrtho && cam instanceof THREE.OrthographicCamera) {
                        syncPerspectiveFromOrthographic(persp, cam, ctrl.target, paneAspect);
                        cameraRef.current = persp;
                        ctrl.object = persp as unknown as THREE.Camera;
                    }
                    updateControls();
                    requestRender();
                };
                switchCameraRef.current = switchCamera;

                const placeBed = () => {
                    const model = cameraBoundsRef.current;
                    if (!model) return;
                    const { current: size } = printerBedRef;
                    bed.place(model, size);
                    const cam = cameraRef.current;
                    if (!size || !cam) return;
                    // All of a bed much larger than the print shows after zooming out.
                    cam.far = Math.max(cam.far, 8 * Math.max(size.width, size.depth));
                    cam.updateProjectionMatrix();
                };
                placeBedRef.current = placeBed;

                // Frames the model in perspective terms. An active orthographic camera takes the
                // same framing, so rebuilding frames the model identically in both projections.
                const frameModel = (model: THREE.Box3, view: CameraView) => {
                    const cam = cameraRef.current;
                    const persp = perspCameraRef.current;
                    const ctrl = controlsRef.current;
                    if (!cam || !persp || !ctrl || model.isEmpty()) return;

                    dropMove();
                    // The resize handler updates only the active camera, so set the pane's aspect here.
                    if (el.clientWidth > 0 && el.clientHeight > 0) {
                        paneAspect = el.clientWidth / el.clientHeight;
                    }
                    persp.aspect = paneAspect;
                    // Drop what is left of a drag's glide, so it cannot turn the new view.
                    ctrl.enableDamping = false;
                    ctrl.update();
                    ctrl.enableDamping = true;
                    framePerspectiveCamera(persp, model, ctrl.target, view);
                    if (cam instanceof THREE.OrthographicCamera) {
                        matchOrthographicToPerspective(cam, persp, ctrl.target, paneAspect);
                    }
                    cameraBoundsRef.current = model.clone();
                    placeBed();
                    updateControls();
                };
                frameModelRef.current = frameModel;
                glideToRef.current = (model, view) => {
                    const cam = cameraRef.current;
                    if (!cam) return;
                    const from = readCameraPose(cam, controls.target);
                    frameModel(model, view);
                    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
                    move = {
                        view,
                        ms: CAMERA_GLIDE_MS,
                        startedAt: performance.now(),
                        show: createCameraGlide(cam, controls.target, from),
                    };
                };

                const resize = () => {
                    if (!el || !cameraRef.current || !rendererRef.current) return;
                    const w = el.clientWidth;
                    const h = el.clientHeight;
                    // Hidden behind 2D or the guides: keep the view for when the pane is back.
                    if (w <= 0 || h <= 0) return;
                    if (rendererRef.current.getPixelRatio() !== screenPixelRatio())
                        rendererRef.current.setPixelRatio(screenPixelRatio());
                    rendererRef.current.setSize(w, h);
                    stepMove(true);
                    refitCameraToAspect(
                        cameraRef.current,
                        controls.target,
                        cameraBoundsRef.current,
                        paneAspect,
                        w / h,
                        camera.fov
                    );
                    paneAspect = w / h;
                    requestRender();
                    onViewChangeRef.current?.();
                };
                const ro = new ResizeObserver(resize);
                ro.observe(el);
                // Moving the window to a screen with another density changes no size.
                let density: MediaQueryList | null = null;
                const watchDensity = () => {
                    density?.removeEventListener('change', onDensityChange);
                    density = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
                    density.addEventListener('change', onDensityChange);
                };
                const onDensityChange = () => {
                    watchDensity();
                    resize();
                };
                watchDensity();

                // Watch for theme changes
                const updateBackgroundForTheme = () => {
                    const isDarkMode = document.documentElement.classList.contains('dark');
                    if (sceneRef.current) {
                        sceneRef.current.background = new THREE.Color(canvasColor(isDarkMode));
                    }
                    bed.setDark(isDarkMode);
                    requestRender();
                };

                const themeObserver = new MutationObserver(() => {
                    updateBackgroundForTheme();
                });
                themeObserver.observe(document.documentElement, {
                    attributes: true,
                    attributeFilter: ['class'],
                });

                // Draws only what changed: a still view of a large model would otherwise keep the
                // graphics card, or without one every CPU core, busy for nothing.
                let wasActive = false;
                const animate = () => {
                    rafRef.current = requestAnimationFrame(animate);
                    const cameBack = activeRef.current && !wasActive;
                    wasActive = activeRef.current;
                    if (!activeRef.current || !cameraRef.current) return;
                    const moving = move !== null;
                    stepMove();
                    updateControls();
                    if (
                        cameBack ||
                        moving ||
                        countParts() !== shownParts ||
                        !sameView(readCamera(cameraRef.current), shownCamera)
                    )
                        draw();
                };
                rafRef.current = requestAnimationFrame(animate);
                setSceneReady(true);

                disposeScene = () => {
                    if (rafRef.current) cancelAnimationFrame(rafRef.current);
                    ro.disconnect();
                    density?.removeEventListener('change', onDensityChange);
                    themeObserver.disconnect();
                    discardModel(modelGroup);
                    controls.dispose();
                    bed.dispose();
                    dropMove();
                    picker.dispose();
                    pickerRef.current = null;
                    renderer.domElement.removeEventListener('dblclick', onDoubleClick);
                    renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
                    renderer.domElement.removeEventListener(
                        'webglcontextrestored',
                        onContextRestored
                    );
                    renderer.dispose();
                    if (renderer.domElement.parentNode)
                        renderer.domElement.parentNode.removeChild(renderer.domElement);
                    // clear refs
                    rendererRef.current = null;
                    sceneRef.current = null;
                    cameraRef.current = null;
                    perspCameraRef.current = null;
                    controlsRef.current = null;
                    modelGroupRef.current = null;
                    switchCameraRef.current = null;
                    frameModelRef.current = null;
                    glideToRef.current = null;
                    placeBedRef.current = null;
                    cameraBoundsRef.current = null;
                    setIsBuilding(false);
                    setSceneReady(false);
                };
            });
        });

        return () => {
            cancelled = true;
            if (firstFrame !== null) window.cancelAnimationFrame(firstFrame);
            if (secondFrame !== null) window.cancelAnimationFrame(secondFrame);
            disposeScene?.();
        };
    }, [mountRef, setIsBuilding, discardModel]);

    return {
        sceneRef,
        cameraRef,
        controlsRef,
        modelGroupRef,
        requestRender,
        switchCamera,
        frameModel,
        fitView,
        cameraView,
        showView,
        setReliefScale,
        capturePicture,
        pickSpot,
        cameraBoundsRef,
        onViewChangeRef,
        sceneReady,
        previewFailure,
    } as const;
}
