import * as SplashScreen from "expo-splash-screen";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  StyleSheet,
  useColorScheme,
  View,
} from "react-native";
import Svg, { Circle, Path } from "react-native-svg";

const SIZE = 160;
const AnimatedView = Animated.View;

/**
 * Branded hand-off from the native launch screen into the app.
 * The S-shaped route represents the connected school community; the gold
 * centre represents the learner at the heart of the SchuleHub ecosystem.
 */
export function AnimatedSplash({ onFinish }: { onFinish: () => void }) {
  const isDark = useColorScheme() === "dark";
  const [rise] = useState(() => new Animated.Value(0));
  const [name] = useState(() => new Animated.Value(0));
  const [cover] = useState(() => new Animated.Value(1));
  const started = useRef(false);

  const start = useCallback(async () => {
    if (started.current) return;
    started.current = true;

    const reduceMotion = await AccessibilityInfo.isReduceMotionEnabled();
    await SplashScreen.hideAsync();

    const timing = (
      value: Animated.Value,
      toValue: number,
      duration: number,
    ) =>
      Animated.timing(value, {
        toValue,
        duration,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      });

    if (reduceMotion) {
      rise.setValue(1);
      name.setValue(1);
      cover.setValue(0);
      onFinish();
      return;
    }

    Animated.sequence([
      Animated.parallel([
        timing(rise, 1, 620),
        Animated.sequence([
          Animated.delay(260),
          timing(name, 1, 360),
        ]),
      ]),
      Animated.delay(280),
      timing(cover, 0, 260),
    ]).start(({ finished }) => {
      if (finished) onFinish();
    });
  }, [cover, name, onFinish, rise]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => void start());
    // Keep a fallback in case the first frame is delayed during cold start.
    const fallback = setTimeout(() => void start(), 700);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(fallback);
    };
  }, [start]);

  const foreground = isDark ? "#FFFFFF" : "#0B5E3B";
  const background = isDark ? "#101113" : "#F9FAFC";

  return (
    <AnimatedView
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.cover, { backgroundColor: background, opacity: cover }]}
    >
      <View style={styles.lockup}>
        <View style={styles.mark}>
          <Svg width={SIZE} height={SIZE} viewBox="0 0 512 512">
            <Path
              fill={foreground}
              d="M170 78h190c33 0 60 17 77 48l19 35H245c-35 0-63 23-63 55 0 20 15 36 36 36h92c59 0 102 42 102 99 0 55-46 101-105 101H146c-32 0-59-17-76-47l-20-36h213c35 0 63-23 63-55 0-20-15-36-36-36h-92c-59 0-102-42-102-99 0-55 46-101 105-101z"
            />
          </Svg>
          <AnimatedView
            style={[
              styles.goldCore,
              {
                opacity: rise,
                transform: [
                  {
                    translateY: rise.interpolate({
                      inputRange: [0, 1],
                      outputRange: [19, 0],
                    }),
                  },
                  {
                    scale: rise.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0.72, 1],
                    }),
                  },
                ],
              },
            ]}
          >
            <Svg width={86} height={86} viewBox="0 0 512 512">
              <Circle cx="256" cy="256" r="43" fill="#F4B400" />
            </Svg>
          </AnimatedView>
        </View>

        <Animated.Text
          style={[
            styles.wordmark,
            {
              color: foreground,
              opacity: name,
              transform: [
                {
                  translateY: name.interpolate({
                    inputRange: [0, 1],
                    outputRange: [9, 0],
                  }),
                },
              ],
            },
          ]}
        >
          SchuleHub
        </Animated.Text>
        <View style={styles.loaderTrack}>
          <AnimatedView
            style={[
              styles.loaderFill,
              {
                opacity: rise,
                transform: [
                  {
                    scaleX: rise.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0.08, 1],
                    }),
                  },
                ],
              },
            ]}
          />
        </View>
      </View>
    </AnimatedView>
  );
}

const styles = StyleSheet.create({
  cover: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
  },
  lockup: {
    alignItems: "center",
    justifyContent: "center",
    marginTop: -12,
  },
  mark: {
    width: SIZE,
    height: SIZE,
    alignItems: "center",
    justifyContent: "center",
  },
  goldCore: {
    position: "absolute",
    width: 86,
    height: 86,
    alignItems: "center",
    justifyContent: "center",
  },
  wordmark: {
    marginTop: 14,
    fontSize: 29,
    lineHeight: 36,
    fontWeight: "800",
    letterSpacing: -1.1,
  },
  loaderTrack: {
    width: 76,
    height: 3,
    marginTop: 24,
    borderRadius: 2,
    overflow: "hidden",
    backgroundColor: "#0B5E3B20",
  },
  loaderFill: {
    width: "100%",
    height: "100%",
    borderRadius: 2,
    backgroundColor: "#F4B400",
    transformOrigin: "left",
  },
});
