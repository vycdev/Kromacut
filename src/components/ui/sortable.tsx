'use client';
import { useTranslation } from 'react-i18next';
import {
    type Announcements,
    closestCenter,
    DndContext,
    type DragEndEvent,
    type DraggableAttributes,
    type DraggableSyntheticListeners,
    DragOverlay,
    type DragStartEvent,
    type DropAnimation,
    defaultDropAnimationSideEffects,
    KeyboardSensor,
    MouseSensor,
    TouchSensor,
    type UniqueIdentifier,
    useSensor,
    useSensors,
} from '@dnd-kit/core';
import { restrictToParentElement, restrictToVerticalAxis } from '@dnd-kit/modifiers';
import {
    arrayMove,
    SortableContext,
    sortableKeyboardCoordinates,
    useSortable,
    verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Slot } from '@radix-ui/react-slot';
import * as React from 'react';
import * as ReactDOM from 'react-dom';
import { useComposedRefs } from '@/components/ui/compose-refs';
import { cn } from '@/lib/utils';

const VERTICAL_MODIFIERS = [restrictToVerticalAxis, restrictToParentElement];

interface SortableRootContextValue {
    items: UniqueIdentifier[];
    activeId: UniqueIdentifier | null;
}

const SortableRootContext = React.createContext<SortableRootContextValue | null>(null);

function useSortableContext(consumerName: string) {
    const context = React.useContext(SortableRootContext);
    if (!context) throw new Error(`\`${consumerName}\` must be used within \`Sortable\``);
    return context;
}

interface SortableProps {
    value: string[];
    onValueChange?: (items: string[]) => void;
    children?: React.ReactNode;
}

function Sortable({ value, onValueChange, children }: SortableProps) {
    const { t } = useTranslation('workspace');
    const id = React.useId();
    const [activeId, setActiveId] = React.useState<UniqueIdentifier | null>(null);
    const sensors = useSensors(
        useSensor(MouseSensor),
        useSensor(TouchSensor),
        useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
    );

    const onDragStart = React.useCallback((event: DragStartEvent) => {
        if (!event.activatorEvent.defaultPrevented) setActiveId(event.active.id);
    }, []);

    const onDragEnd = React.useCallback(
        (event: DragEndEvent) => {
            if (event.activatorEvent.defaultPrevented) return;
            const { active, over } = event;
            if (over && active.id !== over.id) {
                const activeIndex = value.indexOf(String(active.id));
                const overIndex = value.indexOf(String(over.id));
                if (activeIndex !== -1 && overIndex !== -1) {
                    onValueChange?.(arrayMove(value, activeIndex, overIndex));
                }
            }
            setActiveId(null);
        },
        [value, onValueChange]
    );

    const onDragCancel = React.useCallback((event: DragEndEvent) => {
        if (!event.activatorEvent.defaultPrevented) setActiveId(null);
    }, []);

    const announcements: Announcements = React.useMemo(() => {
        const moveText = (
            key: 'sortable.moved' | 'sortable.moving',
            active: DragEndEvent['active'],
            over: DragEndEvent['over']
        ) => {
            if (!over) return t('sortable.outsideDropArea');
            const overIndex = over.data.current?.sortable.index ?? 0;
            const activeIndex = active.data.current?.sortable.index ?? 0;
            return t(key, {
                item: active.id.toString(),
                direction: t(overIndex > activeIndex ? 'sortable.down' : 'sortable.up'),
                position: overIndex + 1,
                total: value.length,
            });
        };
        return {
            onDragStart: ({ active }) =>
                t('sortable.grabbed', {
                    item: active.id.toString(),
                    position: (active.data.current?.sortable.index ?? 0) + 1,
                    total: value.length,
                }),
            onDragOver: ({ active, over }) => moveText('sortable.moved', active, over),
            onDragMove: ({ active, over }) => moveText('sortable.moving', active, over),
            onDragEnd: ({ active, over }) =>
                over
                    ? t('sortable.droppedAtPosition', {
                          item: active.id.toString(),
                          position: (over.data.current?.sortable.index ?? 0) + 1,
                          total: value.length,
                      })
                    : t('sortable.droppedUnchanged', { item: active.id.toString() }),
            onDragCancel: ({ active }) =>
                t('sortable.cancelled', {
                    item: active.id.toString(),
                    position: (active.data.current?.sortable.index ?? 0) + 1,
                    total: value.length,
                }),
        };
    }, [value.length, t]);

    const screenReaderInstructions = React.useMemo(
        () => ({ draggable: t('sortable.instructionsVertical') }),
        [t]
    );
    const contextValue = React.useMemo(() => ({ items: value, activeId }), [value, activeId]);

    return (
        <SortableRootContext.Provider value={contextValue}>
            <DndContext
                id={id}
                collisionDetection={closestCenter}
                modifiers={VERTICAL_MODIFIERS}
                sensors={sensors}
                onDragStart={onDragStart}
                onDragEnd={onDragEnd}
                onDragCancel={onDragCancel}
                accessibility={{ announcements, screenReaderInstructions }}
            >
                {children}
            </DndContext>
        </SortableRootContext.Provider>
    );
}

interface SortableContentProps extends React.ComponentProps<'div'> {
    asChild?: boolean;
}

function SortableContent({ asChild, children, ref, ...props }: SortableContentProps) {
    const { items } = useSortableContext('SortableContent');
    const Comp = asChild ? Slot : 'div';
    return (
        <SortableContext items={items} strategy={verticalListSortingStrategy}>
            <Comp data-slot="sortable-content" {...props} ref={ref}>
                {children}
            </Comp>
        </SortableContext>
    );
}

interface SortableItemContextValue {
    id: string;
    attributes: DraggableAttributes;
    listeners: DraggableSyntheticListeners | undefined;
    isDragging: boolean;
    disabled?: boolean;
}

const SortableItemContext = React.createContext<SortableItemContextValue | null>(null);

interface SortableItemProps extends React.ComponentProps<'div'> {
    value: UniqueIdentifier;
    asChild?: boolean;
    disabled?: boolean;
}

function SortableItem({
    value,
    style,
    asChild,
    disabled,
    className,
    ref,
    ...props
}: SortableItemProps) {
    useSortableContext('SortableItem');
    const id = React.useId();
    const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
        id: value,
        disabled,
    });
    const composedRef = useComposedRefs(ref, (node) => {
        if (!disabled) setNodeRef(node);
    });
    const itemContext = React.useMemo(
        () => ({ id, attributes, listeners, isDragging, disabled }),
        [id, attributes, listeners, isDragging, disabled]
    );
    const Comp = asChild ? Slot : 'div';
    return (
        <SortableItemContext.Provider value={itemContext}>
            <Comp
                id={id}
                data-disabled={disabled}
                data-dragging={isDragging ? '' : undefined}
                data-slot="sortable-item"
                {...props}
                ref={composedRef}
                style={{ transform: CSS.Translate.toString(transform), transition, ...style }}
                className={cn(
                    'focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-offset-1 data-dragging:cursor-grabbing',
                    isDragging && 'opacity-50',
                    disabled && 'pointer-events-none opacity-50',
                    className
                )}
            />
        </SortableItemContext.Provider>
    );
}

interface SortableItemHandleProps extends React.ComponentProps<'button'> {
    asChild?: boolean;
}

function SortableItemHandle({
    asChild,
    disabled,
    className,
    ref,
    ...props
}: SortableItemHandleProps) {
    const item = React.useContext(SortableItemContext);
    if (!item) throw new Error('`SortableItemHandle` must be used within `SortableItem`');
    const isDisabled = disabled ?? item.disabled;
    const Comp = asChild ? Slot : 'button';
    return (
        <Comp
            type="button"
            aria-controls={item.id}
            data-disabled={isDisabled}
            data-dragging={item.isDragging ? '' : undefined}
            data-slot="sortable-item-handle"
            {...props}
            {...(isDisabled ? {} : item.attributes)}
            {...(isDisabled ? {} : item.listeners)}
            ref={ref}
            className={cn(
                'select-none cursor-grab data-dragging:cursor-grabbing disabled:pointer-events-none disabled:opacity-50',
                className
            )}
            disabled={isDisabled}
        />
    );
}

const dropAnimation: DropAnimation = {
    sideEffects: defaultDropAnimationSideEffects({ styles: { active: { opacity: '0.4' } } }),
};

function SortableOverlay({ children }: { children?: React.ReactNode }) {
    const { activeId } = useSortableContext('SortableOverlay');
    const [mounted, setMounted] = React.useState(false);
    React.useLayoutEffect(() => setMounted(true), []);
    if (!mounted || !globalThis.document?.body) return null;
    return ReactDOM.createPortal(
        <DragOverlay
            dropAnimation={dropAnimation}
            modifiers={VERTICAL_MODIFIERS}
            className="cursor-grabbing"
        >
            {activeId ? children : null}
        </DragOverlay>,
        globalThis.document.body
    );
}

export { Sortable, SortableContent, SortableItem, SortableItemHandle, SortableOverlay };
