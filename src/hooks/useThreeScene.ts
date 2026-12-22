import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
    createCameraApproach,
    currentCameraView,
    framePerspectiveCamera,
    keepCameraOutsideBounds,
    matchOrthographicToPerspective,
    orthographicFromPerspective,
    PREVIEW_CAMERA_UP,
    refitCameraToAspect,
    syncPerspectiveFromOrthographic,
    type CameraView,
} from '../lib/cameraProjection.ts';
import { createPrintBed, PRINT_BED_NAME } from '../lib/printBed.ts';
import type { PictureOptions } from '../lib/pictureOptions.ts';

/** How much of what was in view a double-click leaves, and how long it takes to get there. */
const APPROACH = { scale: 0.4, ms: 300 };

/** The app's `--canvas` colour behind the model. */
const canvasColor = (dark: boolean) => (dark ? 0x0b0c0d : 0xeceff3);

/** Double resolution stops here: larger drawing buffers can run a graphics card out of memory. */
const MAX_PICTURE_SIDE = 8192;

export function useThreeScene(
    mountRef: React.RefObject<HTMLDivElement | null>,
    setIsBuilding: (v: boolean) => void,
    discardModel: (group: THREE.Group) => void,
    active = true
) {
    const rafRef = useRef<number | null>(null);
    const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
    const sceneRef = useRef<THREE.Scene | null>(null);
    const cameraRef = useRef<THREE.PerspectiveCamera | THREE.OrthographicCamera | null>(null);
    const perspCameraRef = useRef<THREE.PerspectiveCamera | null>(null);
    const controlsRef = useRef<OrbitControls | null>(null);
    const modelGroupRef = useRef<THREE.Group | null>(null);
    const materialRef = useRef<THREE.MeshStandardMaterial | null>(null);
    // Original model bounds, set when framed; the constraint adds its keep-out margin.
    const cameraBoundsRef = useRef<THREE.Box3 | null>(null);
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
    const requestRender = useCallback(() => requestRenderRef.current?.(), []);
    const switchCamera = useCallback((isOrtho: boolean) => switchCameraRef.current?.(isOrtho), []);
    const showView = useCallback((view: CameraView) => {
        const model = cameraBoundsRef.current;
        if (!model) return;
        chosenViewRef.current = view;
        frameModelRef.current?.(model, view);
        requestRenderRef.current?.();
    }, []);
    /** Shows a newly built model in its first view. */
    const frameModel = useCallback((model: THREE.Box3) => {
        chosenViewRef.current = 'tilted';
        frameModelRef.current?.(model, 'tilted');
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
                renderer.render(scene, cameraRef.current!);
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
                renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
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

                // Container for the model parts
                const modelGroup = new THREE.Group();
                scene.add(modelGroup);
                modelGroupRef.current = modelGroup;

                const material = new THREE.MeshStandardMaterial({
                    color: 0xffffff,
                    side: THREE.FrontSide,
                    metalness: 0,
                    roughness: 0.7,
                    flatShading: true,
                });
                materialRef.current = material;

                // (Optional) Add a placeholder if needed, or just leave empty group until build.
                // For backwards compat with "last mesh" hack:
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

                // A double-click on the model moves closer to that spot; one beside it fits the
                // model again. Turning, panning or zooming by hand takes over on the way.
                let approach: { startedAt: number; show: (progress: number) => void } | null = null;
                const stepApproach = (finish = false) => {
                    if (!approach) return;
                    const progress = finish
                        ? 1
                        : Math.min(1, (performance.now() - approach.startedAt) / APPROACH.ms);
                    approach.show(progress * (2 - progress));
                    if (progress === 1) approach = null;
                };
                controls.addEventListener('start', () => {
                    approach = null;
                });
                const raycaster = new THREE.Raycaster();
                const onDoubleClick = (event: MouseEvent) => {
                    const cam = cameraRef.current;
                    if (!cam || !controls.enabled || !cameraBoundsRef.current) return;
                    const pane = renderer.domElement.getBoundingClientRect();
                    raycaster.setFromCamera(
                        new THREE.Vector2(
                            ((event.clientX - pane.left) / pane.width) * 2 - 1,
                            1 - ((event.clientY - pane.top) / pane.height) * 2
                        ),
                        cam
                    );
                    // Rays also hit hidden meshes, such as the layers above the previewed ones.
                    const shown = modelGroup.children.filter((part) => part.visible);
                    const hit = raycaster.intersectObjects(shown)[0];
                    if (!hit) {
                        fitViewRef.current();
                        return;
                    }
                    approach = {
                        startedAt: performance.now(),
                        show: createCameraApproach(cam, controls.target, hit.point, APPROACH.scale),
                    };
                    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches)
                        stepApproach(true);
                };
                renderer.domElement.addEventListener('dblclick', onDoubleClick);

                const shownCamera = new THREE.Matrix4();
                const cameraMatrix = new THREE.Matrix4();
                const requestRender = () => {
                    if (!rendererRef.current || !sceneRef.current || !cameraRef.current) return;
                    stepApproach();
                    updateControls();
                    if (cameraBoundsRef.current)
                        setCameraView(currentCameraView(cameraRef.current, controls.target));
                    bed.object.visible =
                        cameraBoundsRef.current !== null &&
                        modelGroup.children.length > 0 &&
                        // Seen from below, the grid would cover the print's face.
                        cameraRef.current.position.z > cameraBoundsRef.current.min.z;
                    rendererRef.current.render(sceneRef.current, cameraRef.current);
                    cameraMatrix.multiplyMatrices(
                        cameraRef.current.projectionMatrix,
                        cameraRef.current.matrixWorldInverse
                    );
                    if (cameraMatrix.equals(shownCamera)) return;
                    shownCamera.copy(cameraMatrix);
                    onViewChangeRef.current?.();
                };
                requestRenderRef.current = requestRender;

                // The aspect ratio the current view was framed or refitted for.
                let paneAspect = el.clientWidth / el.clientHeight;

                const switchCamera = (isOrtho: boolean) => {
                    const cam = cameraRef.current;
                    const persp = perspCameraRef.current;
                    const ctrl = controlsRef.current;
                    if (!cam || !persp || !ctrl) return;

                    stepApproach(true);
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

                // Frames the model in perspective terms. An active orthographic camera takes the
                // same framing, so rebuilding frames the model identically in both projections.
                const frameModel = (model: THREE.Box3, view: CameraView) => {
                    const cam = cameraRef.current;
                    const persp = perspCameraRef.current;
                    const ctrl = controlsRef.current;
                    if (!cam || !persp || !ctrl || model.isEmpty()) return;

                    approach = null;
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
                    bed.place(model);
                    updateControls();
                };
                frameModelRef.current = frameModel;

                const resize = () => {
                    if (!el || !cameraRef.current || !rendererRef.current) return;
                    const w = el.clientWidth;
                    const h = el.clientHeight;
                    // Hidden behind 2D or the guides: keep the view for when the pane is back.
                    if (w <= 0 || h <= 0) return;
                    rendererRef.current.setSize(w, h);
                    stepApproach(true);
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

                const animate = () => {
                    if (activeRef.current) requestRender();
                    rafRef.current = requestAnimationFrame(animate);
                };
                rafRef.current = requestAnimationFrame(animate);
                setSceneReady(true);

                disposeScene = () => {
                    if (rafRef.current) cancelAnimationFrame(rafRef.current);
                    ro.disconnect();
                    themeObserver.disconnect();
                    discardModel(modelGroup);
                    controls.dispose();
                    material.dispose();
                    bed.dispose();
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
                    materialRef.current = null;
                    switchCameraRef.current = null;
                    frameModelRef.current = null;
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
        rendererRef,
        sceneRef,
        cameraRef,
        controlsRef,
        modelGroupRef,
        materialRef,
        requestRender,
        switchCamera,
        frameModel,
        fitView,
        cameraView,
        showView,
        capturePicture,
        cameraBoundsRef,
        onViewChangeRef,
        sceneReady,
        previewFailure,
    } as const;
}
