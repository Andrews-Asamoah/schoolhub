import { Image } from "expo-image";
import { Minus, Plus } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import {
  Animated,
  Modal,
  PanResponder,
  Pressable,
  StatusBar,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  clampPan,
  clampScale,
  coverScale,
  cropRect,
  type CropView,
} from "@/lib/crop";
import { fonts, radius, spacing, type } from "@/theme/theme";
import { Button } from "./Button";
import { Text } from "./Typography";

export type CropRect = ReturnType<typeof cropRect>;
type Source = { uri: string; width: number; height: number };

const touchDistance = (touches: readonly { pageX: number; pageY: number }[]) =>
  Math.hypot(
    touches[0]!.pageX - touches[1]!.pageX,
    touches[0]!.pageY - touches[1]!.pageY,
  );

/**
 * Full-screen "move and zoom" step for profile photos. Drag to reposition,
 * pinch (or use the buttons) to zoom; the square inside the frame is returned
 * in source pixels. Built on plain touch events, so it works inside a Modal.
 */
export function PhotoCropper({
  source,
  busy,
  onCancel,
  onDone,
}: {
  source: Source | null;
  busy?: boolean;
  onCancel: () => void;
  onDone: (rect: CropRect) => void;
}) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const frame = Math.min(width - spacing.xl * 2, 360);
  const [, bump] = useState(0);
  const view = useRef({ scale: 1, tx: 0, ty: 0 });
  const gesture = useRef({
    count: 0,
    originTx: 0,
    originTy: 0,
    originDx: 0,
    originDy: 0,
    pinchDistance: 0,
    pinchScale: 1,
  });
  const [scale] = useState(() => new Animated.Value(1));
  const [tx] = useState(() => new Animated.Value(0));
  const [ty] = useState(() => new Animated.Value(0));
  const dims = useRef({ w: 1, h: 1, frame });
  const sourceWidth = source?.width ?? 1;
  const sourceHeight = source?.height ?? 1;
  useEffect(() => {
    dims.current = { w: sourceWidth, h: sourceHeight, frame };
  }, [sourceWidth, sourceHeight, frame]);

  const apply = (next: { scale: number; tx: number; ty: number }) => {
    const s = clampScale(next.scale);
    const pan = clampPan({
      imageWidth: dims.current.w,
      imageHeight: dims.current.h,
      frame: dims.current.frame,
      scale: s,
      tx: next.tx,
      ty: next.ty,
    });
    view.current = { scale: s, ...pan };
    scale.setValue(s);
    tx.setValue(pan.tx);
    ty.setValue(pan.ty);
  };

  // The handlers below only run on touch events, never during render.
  // eslint-disable-next-line react-hooks/refs
  const [responder] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        gesture.current.count = 0;
      },
      onPanResponderMove: (event, move) => {
        const g = gesture.current;
        const touches = event.nativeEvent.touches;
        if (touches.length !== g.count) {
          // A finger was added or lifted: restart from the current state.
          g.count = touches.length;
          g.originTx = view.current.tx;
          g.originTy = view.current.ty;
          g.originDx = move.dx;
          g.originDy = move.dy;
          g.pinchScale = view.current.scale;
          g.pinchDistance = touches.length >= 2 ? touchDistance(touches) : 0;
        }
        if (touches.length >= 2 && g.pinchDistance > 0) {
          apply({
            scale: g.pinchScale * (touchDistance(touches) / g.pinchDistance),
            tx: view.current.tx,
            ty: view.current.ty,
          });
        } else {
          apply({
            scale: view.current.scale,
            tx: g.originTx + (move.dx - g.originDx),
            ty: g.originTy + (move.dy - g.originDy),
          });
        }
      },
      onPanResponderRelease: () => bump((n) => n + 1),
    }),
  );

  if (!source) return null;
  const base = coverScale({
    imageWidth: source.width,
    imageHeight: source.height,
    frame,
  });
  const zoom = (factor: number) => {
    apply({ ...view.current, scale: view.current.scale * factor });
    bump((n) => n + 1);
  };
  const confirm = () => {
    const v = view.current;
    const state: CropView = {
      imageWidth: source.width,
      imageHeight: source.height,
      frame,
      ...v,
    };
    onDone(cropRect(state));
  };

  return (
    <Modal
      visible
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onCancel}
    >
      <StatusBar barStyle="light-content" />
      <View
        style={{
          flex: 1,
          backgroundColor: "#0B0B10",
          paddingTop: insets.top + spacing.lg,
          paddingBottom: insets.bottom + spacing.lg,
          paddingHorizontal: spacing.xl,
          justifyContent: "space-between",
        }}
      >
        <View style={{ gap: spacing.xs }}>
          <Text
            accessibilityRole="header"
            style={[type.title, { color: "#FFFFFF" }]}
          >
            Move and zoom
          </Text>
          <Text style={[type.caption, { color: "#B4B4C0" }]}>
            Drag to reposition. Pinch or use the buttons to zoom.
          </Text>
        </View>

        <View style={{ alignItems: "center", gap: spacing.lg }}>
          <View
            {...responder.panHandlers}
            accessible
            accessibilityLabel="Photo crop area. Use the zoom buttons to resize."
            style={{
              width: frame,
              height: frame,
              borderRadius: frame * 0.36,
              overflow: "hidden",
              backgroundColor: "#000000",
              borderWidth: 2,
              borderColor: "rgba(255,255,255,0.85)",
            }}
          >
            <Animated.View
              pointerEvents="none"
              style={{
                position: "absolute",
                left: (frame - source.width * base) / 2,
                top: (frame - source.height * base) / 2,
                width: source.width * base,
                height: source.height * base,
                transform: [{ translateX: tx }, { translateY: ty }, { scale }],
              }}
            >
              <Image
                source={{ uri: source.uri }}
                style={{ width: "100%", height: "100%" }}
                contentFit="fill"
              />
            </Animated.View>
          </View>
          <View style={{ flexDirection: "row", gap: spacing.lg }}>
            {[
              { label: "Zoom out", factor: 1 / 1.25, Icon: Minus },
              { label: "Zoom in", factor: 1.25, Icon: Plus },
            ].map(({ label, factor, Icon }) => (
              <Pressable
                key={label}
                accessibilityRole="button"
                accessibilityLabel={label}
                disabled={busy}
                onPress={() => zoom(factor)}
                style={({ pressed }) => ({
                  width: 48,
                  height: 48,
                  borderRadius: 24,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: pressed
                    ? "rgba(255,255,255,0.28)"
                    : "rgba(255,255,255,0.14)",
                })}
              >
                <Icon size={22} color="#FFFFFF" />
              </Pressable>
            ))}
          </View>
        </View>

        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: spacing.md,
          }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Cancel"
            disabled={busy}
            onPress={onCancel}
            style={{
              flex: 1,
              minHeight: 48,
              alignItems: "center",
              justifyContent: "center",
              borderRadius: radius.pill,
              backgroundColor: "rgba(255,255,255,0.14)",
            }}
          >
            <Text
              style={[
                type.bodyStrong,
                { color: "#FFFFFF", fontFamily: fonts.semibold },
              ]}
            >
              Cancel
            </Text>
          </Pressable>
          <View style={{ flex: 1 }}>
            <Button
              label="Use photo"
              onPress={confirm}
              loading={busy}
              disabled={busy}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}
