import { useToast } from "@/components/Toast";
import { openPortalTool } from "@/lib/portal-tools";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { File } from "expo-file-system";
import { unregisterSchoolPush } from "@/features/shared/push";
import { router } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import {
  Bell,
  Camera,
  CalendarDays,
  LockKeyhole,
  LogOut,
  Mail,
  MapPin,
  Phone,
  UserRound,
} from "lucide-react-native";
import { useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { removeMyAvatar, uploadMyAvatar } from "@/api/shared";
import { Avatar } from "@/components/Avatar";
import { Button } from "@/components/Button";
import { Card } from "@/components/Surface";
import { ProgressRing } from "@/components/Charts";
import { ActionSheet, ConfirmDialog } from "@/components/Dialogs";
import { PhotoCropper, type CropRect } from "@/components/PhotoCropper";
import { IconChip } from "@/components/ModulePrimitives";
import { EmptyState, ErrorState } from "@/components/States";
import { ListRow } from "@/components/ListRow";
import { Screen } from "@/components/Screen";
import { SegmentedControl } from "@/components/SegmentedControl";
import { SkeletonHero, SkeletonRow } from "@/components/Skeleton";
import { Text } from "@/components/Typography";
import { useScopedMutation } from "@/features/shared/mutations";
import { useMyProfileQuery } from "@/features/shared/queries";
import { ROLE_LABELS } from "@/lib/permissions";
import { setActiveRole, useSession } from "@/lib/session";
import { ApiError, SessionChangedError } from "@/lib/api-error";
import { signOut } from "@/lib/sign-out";
import {
  fonts,
  radius,
  useTheme,
  type SchemePreference,
  spacing,
  type,
} from "@/theme/theme";

/** Resolves once a just-closed modal has finished its exit animation. */
const modalSettled = () =>
  new Promise<void>((resolve) => setTimeout(resolve, 450));

export default function ProfileScreen() {
  const query = useMyProfileQuery();
  const session = useSession();
  const theme = useTheme();
  const { show } = useToast();
  const upload = useScopedMutation(uploadMyAvatar);
  const remove = useScopedMutation(removeMyAvatar);

  const [busy, setBusy] = useState(false);
  const picking = useRef(false);
  const [cropSource, setCropSource] = useState<{
    uri: string;
    width: number;
    height: number;
  } | null>(null);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [photoMenu, setPhotoMenu] = useState(false);

  function reportAvatarFailure(failure: unknown) {
    if (failure instanceof SessionChangedError) return;
    if (failure instanceof ApiError && failure.status === 503) {
      show({
        message:
          "The school server’s photo storage is unavailable. Contact your administrator.",
        tone: "error",
      });
    } else if (failure instanceof ApiError && failure.status === 413) {
      show({
        message: "That photo is too large. Choose a smaller image.",
        tone: "error",
      });
    } else if (failure instanceof ApiError && failure.status === 400) {
      show({
        message:
          "The server could not process that photo. Try a different image.",
        tone: "error",
      });
    } else {
      show({
        message:
          "We couldn't update your profile photo. Try another image or check your connection.",
        tone: "error",
      });
    }
  }

  /** Step 1: take or choose a photo, shrink it, then open the cropper. */
  async function pickAvatar(source: "camera" | "library") {
    if (picking.current) return;
    picking.current = true;
    try {
      // The photo sheet is a modal that is still animating away. Starting the
      // system picker on top of it freezes the screen, so let it finish first.
      await modalSettled();
      if (source === "camera") {
        const access = await ImagePicker.requestCameraPermissionsAsync();
        if (!access.granted) {
          show({
            message:
              "Allow camera access in your phone settings to take a photo.",
            tone: "error",
          });
          return;
        }
      }
      // Cropping happens in our own screen, so the system picker only has to
      // hand back the original (no in-picker crop, no re-encoding).
      const options: ImagePicker.ImagePickerOptions = {
        mediaTypes: ["images"],
        allowsEditing: false,
        quality: 1,
        exif: false,
      };
      const selection =
        source === "camera"
          ? await ImagePicker.launchCameraAsync(options)
          : await ImagePicker.launchImageLibraryAsync(options);
      if (selection.canceled) return;
      const asset = selection.assets[0];
      if (!asset) throw new Error("The selected photo could not be read.");
      setBusy(true);
      // Shrink once so the cropper never holds a 50-megapixel original.
      const longest = Math.max(asset.width, asset.height);
      const shrink = longest > 1600;
      const small = await ImageManipulator.manipulate(asset.uri)
        .resize(
          asset.width >= asset.height
            ? { width: shrink ? 1600 : asset.width }
            : { height: shrink ? 1600 : asset.height },
        )
        .renderAsync();
      const saved = await small.saveAsync({
        format: SaveFormat.JPEG,
        compress: 0.9,
      });
      await modalSettled();
      setCropSource({
        uri: saved.uri,
        width: saved.width,
        height: saved.height,
      });
    } catch (failure) {
      reportAvatarFailure(failure);
    } finally {
      picking.current = false;
      setBusy(false);
    }
  }

  /** Step 2: crop the chosen square, shrink to 512 px and upload. */
  async function uploadAvatar(rect: CropRect) {
    if (!cropSource) return;
    setBusy(true);
    try {
      const rendered = await ImageManipulator.manipulate(cropSource.uri)
        .crop(rect)
        .resize({ width: 512 })
        .renderAsync();
      const resized = await rendered.saveAsync({
        format: SaveFormat.JPEG,
        compress: 0.82,
      });
      const file = new File(resized.uri);
      try {
        await upload.mutateAsync({ file, mimeType: "image/jpeg" });
        show({ message: "Profile photo updated.", tone: "success" });
        setCropSource(null);
      } finally {
        try {
          if (file.exists) file.delete();
        } catch {
          // A cache cleanup failure does not change the upload result.
        }
      }
    } catch (failure) {
      reportAvatarFailure(failure);
    } finally {
      setBusy(false);
    }
  }

  async function removeAvatar() {
    try {
      await remove.mutateAsync(undefined);
      show({ message: "Profile photo removed.", tone: "success" });
    } catch {
      show({
        message: "We couldn't remove your profile photo. Please try again.",
        tone: "error",
      });
    }
  }

  async function switchRole(role: string) {
    try {
      void unregisterSchoolPush().catch(() => undefined);
      await setActiveRole(role);
      router.replace("/");
    } catch {
      show({
        message: "We couldn't switch roles. Please try again.",
        tone: "error",
      });
    }
  }

  async function signOutAccount() {
    try {
      await signOut();
      router.replace("/");
    } catch {
      show({
        message:
          "Your local session was cleared, but server sign-out could not be confirmed.",
        tone: "error",
      });
    }
  }

  const profile = query.data?.profile;
  const displayName = profile?.user.name ?? "School account";
  const canUploadAvatar =
    session.activeRole === "teacher" || session.activeRole === "guardian";
  const { colors } = theme;
  const gradient = theme.heroGradient ?? (["#4F46E5", "#9333EA"] as const);
  const details = profile?.profile;
  const completeness = details
    ? (() => {
        const fields = [
          profile.user.image,
          details.phone,
          details.residentialAddress,
          details.city,
          details.region,
          details.emergencyContactName,
          details.emergencyContactPhone,
          details.emergencyRelationship,
        ];
        return Math.round(
          (fields.filter((f) => f && String(f).trim()).length / fields.length) *
            100,
        );
      })()
    : 0;
  const place = [details?.city, details?.region].filter(Boolean).join(", ");
  const contact = [
    { icon: Mail, label: "Email", value: profile?.user.email },
    { icon: Phone, label: "Phone", value: details?.phone },
    { icon: MapPin, label: "Location", value: place },
  ].filter((row) => row.value);

  return (
    <Screen
      title="Profile"
      subtitle="Your account and app settings"
      refreshing={query.isRefetching}
      onRefresh={() => void query.refetch()}
    >
      {query.isPending ? (
        <View style={{ gap: spacing.lg }}>
          <SkeletonHero />
          <Card>
            <SkeletonRow />
            <SkeletonRow />
          </Card>
        </View>
      ) : query.isError ? (
        <ErrorState
          title="Unable to load your profile"
          message="Check your connection and try again."
          actionLabel="Retry"
          onAction={() => void query.refetch()}
          hue="pink"
        />
      ) : !profile ? (
        <EmptyState title="Profile unavailable" hue="pink" />
      ) : (
        <View style={{ gap: spacing.xl }}>
          <LinearGradient
            colors={gradient}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={{
              borderRadius: radius.xl + 4,
              padding: spacing.xl,
              alignItems: "center",
              gap: spacing.md,
              overflow: "hidden",
            }}
          >
            <View
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={{
                position: "absolute",
                top: -60,
                right: -40,
                width: 180,
                height: 180,
                borderRadius: 90,
                backgroundColor: "rgba(255,255,255,0.12)",
              }}
            />
            <View>
              <View
                style={{
                  padding: 4,
                  borderRadius: 96 * 0.36 + 4,
                  backgroundColor: "rgba(255,255,255,0.9)",
                }}
              >
                <Avatar name={displayName} uri={profile.user.image} size={96} />
              </View>
              {canUploadAvatar ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Change profile photo"
                  disabled={busy || upload.isPending || remove.isPending}
                  onPress={() => setPhotoMenu(true)}
                  style={{
                    position: "absolute",
                    right: -4,
                    bottom: -4,
                    width: 40,
                    height: 40,
                    borderRadius: 20,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: colors.card,
                    borderWidth: 3,
                    borderColor: gradient[1],
                  }}
                >
                  <Camera size={18} color={colors.primary} />
                </Pressable>
              ) : null}
            </View>
            <View style={{ alignItems: "center", gap: 2 }}>
              <Text
                accessibilityRole="header"
                style={[type.title, { color: "#FFFFFF", textAlign: "center" }]}
              >
                {displayName}
              </Text>
              <Text
                style={[
                  type.caption,
                  { color: "#FFFFFF", textAlign: "center" },
                ]}
              >
                {profile.user.email}
              </Text>
            </View>
            <View
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                justifyContent: "center",
                gap: spacing.sm,
              }}
            >
              {[
                session.activeRole ? ROLE_LABELS[session.activeRole] : null,
                profile.username ? `@${profile.username}` : null,
              ]
                .filter((label): label is string => !!label)
                .map((label) => (
                  <View
                    key={label}
                    style={{
                      borderRadius: radius.pill,
                      paddingHorizontal: spacing.md,
                      paddingVertical: 4,
                      backgroundColor: "rgba(255,255,255,0.2)",
                    }}
                  >
                    <Text
                      style={[
                        type.caption,
                        { color: "#FFFFFF", fontFamily: fonts.semibold },
                      ]}
                    >
                      {label}
                    </Text>
                  </View>
                ))}
            </View>
          </LinearGradient>

          {completeness < 100 ? (
            <Card>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: spacing.lg,
                }}
              >
                <ProgressRing
                  label="Complete"
                  value={completeness}
                  hue="violet"
                  size={72}
                />
                <View style={{ flex: 1, gap: spacing.xs }}>
                  <Text style={[type.headline, { color: colors.foreground }]}>
                    Finish your profile
                  </Text>
                  <Text
                    style={[type.caption, { color: colors.mutedForeground }]}
                  >
                    Add your contact and emergency details so the school can
                    reach you.
                  </Text>
                  <Button
                    label="Add details"
                    variant="secondary"
                    onPress={() => openPortalTool("/profile-edit")}
                  />
                </View>
              </View>
            </Card>
          ) : null}

          {contact.length ? (
            <Card>
              {contact.map((row, index) => (
                <ListRow
                  key={row.label}
                  title={String(row.value)}
                  subtitle={row.label}
                  leading={<row.icon size={18} color={colors.primary} />}
                  hue="sky"
                  divider={index < contact.length - 1}
                />
              ))}
            </Card>
          ) : null}

          <View style={{ gap: spacing.sm }}>
            <Text style={[type.headline, { color: colors.foreground }]}>
              Account
            </Text>
            <Card>
              <ListRow
                title="Personal details"
                subtitle="Edit contact and emergency information"
                leading={<UserRound size={18} color={colors.primary} />}
                hue="indigo"
                chevron
                onPress={() => openPortalTool("/profile-edit")}
                divider
              />
              <ListRow
                title="Academic calendar"
                subtitle="Current school year and term"
                leading={<CalendarDays size={18} color={colors.primary} />}
                hue="violet"
                chevron
                onPress={() => openPortalTool("/academic-context")}
                divider
              />
              <ListRow
                title="Notifications"
                subtitle="Choose what you are alerted about"
                leading={<Bell size={18} color={colors.primary} />}
                hue="amber"
                chevron
                onPress={() => openPortalTool("/notification-settings")}
                divider
              />
              <ListRow
                title="Security"
                subtitle="Password and sign-in options"
                leading={<LockKeyhole size={18} color={colors.primary} />}
                hue="emerald"
                chevron
                onPress={() => openPortalTool("/security")}
              />
            </Card>
          </View>

          <View style={{ gap: spacing.sm }}>
            <Text style={[type.headline, { color: colors.foreground }]}>
              Appearance
            </Text>
            <Card>
              <SegmentedControl<SchemePreference>
                accessibilityLabel="Colour theme"
                value={theme.schemePreference}
                onChange={theme.setSchemePreference}
                options={[
                  { value: "system", label: "System" },
                  { value: "light", label: "Light" },
                  { value: "dark", label: "Dark" },
                ]}
              />
            </Card>
          </View>

          {session.roles.length > 1 ? (
            <View style={{ gap: spacing.sm }}>
              <Text style={[type.headline, { color: colors.foreground }]}>
                Switch role
              </Text>
              <SegmentedControl
                accessibilityLabel="Active school role"
                value={session.activeRole ?? session.roles[0]!}
                onChange={(role) => void switchRole(role)}
                options={session.roles.map((role) => ({
                  value: role,
                  label: ROLE_LABELS[role],
                }))}
              />
            </View>
          ) : null}

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Sign out"
            onPress={() => setConfirmSignOut(true)}
            style={({ pressed }) => ({
              flexDirection: "row",
              alignItems: "center",
              gap: spacing.md,
              minHeight: 56,
              padding: spacing.md,
              borderRadius: radius.lg,
              backgroundColor: pressed ? colors.muted : colors.card,
              borderWidth: 1,
              borderColor: colors.border,
            })}
          >
            <IconChip hue="rose" size={36}>
              <LogOut size={18} color={colors.destructive} />
            </IconChip>
            <View style={{ flex: 1 }}>
              <Text
                style={[
                  type.bodyStrong,
                  { color: colors.destructive, fontFamily: fonts.bold },
                ]}
              >
                Sign out
              </Text>
              <Text style={[type.caption, { color: colors.mutedForeground }]}>
                End your session on this device
              </Text>
            </View>
          </Pressable>
          <PhotoCropper
            source={cropSource}
            busy={busy}
            onCancel={() => setCropSource(null)}
            onDone={(rect) => void uploadAvatar(rect)}
          />
          <ActionSheet
            visible={photoMenu}
            title="Profile photo"
            onClose={() => setPhotoMenu(false)}
            actions={[
              {
                label: "Take a photo",
                onPress: () => void pickAvatar("camera"),
              },
              {
                label: "Choose from gallery",
                onPress: () => void pickAvatar("library"),
              },
              ...(profile.user.image
                ? [
                    {
                      label: "Remove photo",
                      destructive: true,
                      onPress: () => void removeAvatar(),
                    },
                  ]
                : []),
            ]}
          />
          <ConfirmDialog
            visible={confirmSignOut}
            title="Sign out?"
            message="You will need to sign in again to use schoolHub on this device."
            confirmLabel="Sign out"
            destructive
            onClose={() => setConfirmSignOut(false)}
            onConfirm={() => {
              setConfirmSignOut(false);
              void signOutAccount();
            }}
          />
        </View>
      )}
    </Screen>
  );
}
