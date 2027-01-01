import * as SplashScreen from "expo-splash-screen";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  StyleSheet,
  View,
} from "react-native";
import { fonts } from "@/theme/theme";

const top = require("../../assets/splash-top.png");
const bottom = require("../../assets/splash-bottom.png");
const dot = require("../../assets/splash-dot.png");
const glow = require("../../assets/splash-glow.png");

const SIZE = 150;
const BAR = 190;
const LETTERS = [..."SchuleHub"];
/** The brand splash is cream in both colour schemes, matching app.json. */
const PAPER = "#EBE9E4";

/** The strokes sweep into the S, the dot glows, the name arrives and a line fills. */
export function AnimatedSplash({ onFinish }: { onFinish: () => void }) {
  const [sweep] = useState(() => new Animated.Value(0));
  const [pop] = useState(() => new Animated.Value(0));
  const [shine] = useState(() => new Animated.Value(0));
  const [progress] = useState(() => new Animated.Value(0));
  const [letters] = useState(() => LETTERS.map(() => new Animated.Value(0)));
  const [cover] = useState(() => new Animated.Value(1));
  const started = useRef(false);

  const start = useCallback(async () => {
    if (started.current) return;
    started.current = true;
    const still = await AccessibilityInfo.isReduceMotionEnabled();
    await SplashScreen.hideAsync();
    const timing = (
      value: Animated.Value,
      toValue: number,
      duration: number,
      delay = 0,
      easing = Easing.out(Easing.cubic),
    ) =>
      Animated.timing(value, {
        toValue,
        duration,
        delay,
        easing,
        useNativeDriver: true,
      });
    const fadeOut = timing(cover, 0, 250);
    if (still) {
      [sweep, pop, progress, ...letters].forEach((value) => value.setValue(1));
      Animated.sequence([Animated.delay(500), fadeOut]).start(onFinish);
      return;
    }
    Animated.sequence([
      Animated.parallel([
        timing(progress, 1, 2600, 150, Easing.inOut(Easing.quad)),
        timing(sweep, 1, 1000, 100),
        timing(pop, 1, 350, 750, Easing.out(Easing.back(2))),
        Animated.sequence([timing(shine, 1, 450, 1200), timing(shine, 0, 650)]),
        ...letters.map((value, index) =>
          timing(value, 1, 260, 1250 + index * 75),
        ),
      ]),
      Animated.delay(150),
      fadeOut,
    ]).start(onFinish);
  }, [cover, letters, onFinish, pop, progress, shine, sweep]);

  // Never leave the native splash up if the image load event does not arrive.
  const latestStart = useRef(start);
  useEffect(() => {
    latestStart.current = start;
  });
  useEffect(() => {
    const fallback = setTimeout(() => void latestStart.current(), 500);
    return () => clearTimeout(fallback);
  }, []);

  const stroke = (turn: string) => ({
    opacity: sweep.interpolate({
      inputRange: [0, 0.3, 1],
      outputRange: [0, 1, 1],
    }),
    transform: [
      {
        rotate: sweep.interpolate({
          inputRange: [0, 1],
          outputRange: [turn, "0deg"],
        }),
      },
      {
        scale: sweep.interpolate({
          inputRange: [0, 1],
          outputRange: [1.5, 1],
        }),
      },
    ],
  });

  return (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.cover, { opacity: cover }]}
    >
      <View style={styles.mark}>
        <Animated.Image
          source={glow}
          fadeDuration={0}
          style={[
            styles.layer,
            {
              opacity: shine,
              transform: [
                {
                  scale: shine.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.8, 2.2],
                  }),
                },
              ],
            },
          ]}
        />
        <Animated.Image
          source={top}
          fadeDuration={0}
          onLoadEnd={() => void start()}
          style={[styles.layer, stroke("-150deg")]}
        />
        <Animated.Image
          source={bottom}
          fadeDuration={0}
          style={[styles.layer, stroke("-210deg")]}
        />
        <Animated.Image
          source={dot}
          fadeDuration={0}
          style={[styles.layer, { opacity: pop, transform: [{ scale: pop }] }]}
        />
      </View>
      <View style={styles.name}>
        {LETTERS.map((letter, index) => (
          <Animated.Text
            key={index}
            style={[
              styles.letter,
              {
                opacity: letters[index],
                transform: [
                  {
                    translateY: letters[index]!.interpolate({
                      inputRange: [0, 1],
                      outputRange: [10, 0],
                    }),
                  },
                ],
              },
            ]}
          >
            {letter}
          </Animated.Text>
        ))}
      </View>
      <View style={styles.track}>
        <Animated.View
          style={[
            styles.fill,
            {
              transform: [
                {
                  translateX: progress.interpolate({
                    inputRange: [0, 1],
                    outputRange: [-BAR, 0],
                  }),
                },
              ],
            },
          ]}
        />
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  cover: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: PAPER,
  },
  mark: { width: SIZE, height: SIZE },
  layer: { position: "absolute", width: SIZE, height: SIZE },
  name: { flexDirection: "row", marginTop: 4 },
  letter: { color: "#14201B", fontFamily: fonts.extrabold, fontSize: 32 },
  track: {
    width: BAR,
    height: 3,
    marginTop: 18,
    borderRadius: 2,
    overflow: "hidden",
    backgroundColor: "#D5D3CD",
  },
  fill: { width: BAR, height: 3, backgroundColor: "#0B5E3B" },
});
