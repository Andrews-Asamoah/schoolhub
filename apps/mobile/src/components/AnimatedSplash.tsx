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
import { darkTokens, lightTokens } from "@/theme/tokens.generated";
import { fonts } from "@/theme/theme";

const book = require("../../assets/splash.png");
const sun = require("../../assets/splash-sun.png");

/** Matches `imageWidth` in app.json, so the native splash hands over in place. */
const SIZE = 160;

/** Continues the native splash: the sun rises out of the book, then fades to the app. */
export function AnimatedSplash({ onFinish }: { onFinish: () => void }) {
  const colors = useColorScheme() === "dark" ? darkTokens : lightTokens;
  const [rise] = useState(() => new Animated.Value(0));
  const [name] = useState(() => new Animated.Value(0));
  const [cover] = useState(() => new Animated.Value(1));
  const started = useRef(false);

  const start = useCallback(async () => {
    if (started.current) return;
    started.current = true;
    const still = await AccessibilityInfo.isReduceMotionEnabled();
    await SplashScreen.hideAsync();
    if (still) {
      rise.setValue(1);
      name.setValue(1);
    }
    const timing = (value: Animated.Value, toValue: number, duration: number) =>
      Animated.timing(value, {
        toValue,
        duration,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      });
    Animated.sequence([
      Animated.parallel([
        timing(rise, 1, still ? 0 : 650),
        Animated.sequence([
          Animated.delay(still ? 0 : 300),
          timing(name, 1, still ? 0 : 350),
        ]),
      ]),
      Animated.delay(250),
      timing(cover, 0, 250),
    ]).start(onFinish);
  }, [cover, name, onFinish, rise]);

  // Never leave the native splash up if the image load event does not arrive.
  const latestStart = useRef(start);
  useEffect(() => {
    latestStart.current = start;
  });
  useEffect(() => {
    const fallback = setTimeout(() => void latestStart.current(), 500);
    return () => clearTimeout(fallback);
  }, []);

  return (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.cover,
        { backgroundColor: colors.background, opacity: cover },
      ]}
    >
      <View style={styles.mark}>
        <Animated.Image
          source={sun}
          fadeDuration={0}
          style={[
            styles.layer,
            {
              opacity: rise,
              transform: [
                {
                  translateY: rise.interpolate({
                    inputRange: [0, 1],
                    outputRange: [28, 0],
                  }),
                },
              ],
            },
          ]}
        />
        <Animated.Image
          source={book}
          fadeDuration={0}
          onLoadEnd={() => void start()}
          style={styles.layer}
        />
      </View>
      <Animated.Text
        style={[styles.name, { color: colors.foreground, opacity: name }]}
      >
        schoolHub
      </Animated.Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  cover: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
  },
  mark: { width: SIZE, height: SIZE },
  layer: { position: "absolute", width: SIZE, height: SIZE },
  // Placed below centre without moving the mark off the native splash position.
  name: {
    position: "absolute",
    top: "50%",
    marginTop: SIZE / 2 + 4,
    fontFamily: fonts.extrabold,
    fontSize: 28,
    letterSpacing: -0.8,
  },
});
