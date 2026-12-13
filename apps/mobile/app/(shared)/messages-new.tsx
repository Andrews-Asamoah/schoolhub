import { router } from "expo-router";
import {
  Bold,
  Check,
  Italic,
  List,
  ListOrdered,
  Search,
  Send,
  Strikethrough,
  Underline,
  Users,
  X,
} from "lucide-react-native";
import { useState } from "react";
import {
  Pressable,
  ScrollView,
  TextInput,
  StyleSheet,
  View,
} from "react-native";
import { sendMessage } from "@/api/shared";
import { Avatar } from "@/components/Avatar";
import { Button } from "@/components/Button";
import { Card } from "@/components/Surface";
import { EmptyState, ErrorState } from "@/components/States";
import { FormField } from "@/components/FormField";
import { HeaderBackButton } from "@/components/HeaderButtons";
import { Screen } from "@/components/Screen";
import { SkeletonRow } from "@/components/Skeleton";
import { Text } from "@/components/Typography";
import { TextField } from "@/components/TextField";
import { useMessageFieldsForm } from "@/features/shared/message-forms";
import { markdownMessageToHtml } from "@/features/shared/message-rich-text";
import { useScopedMutation } from "@/features/shared/mutations";
import { useMessageRecipientsQuery } from "@/features/shared/queries";
import { fonts, radius, spacing, type, useTheme } from "@/theme/theme";

type Recipient = {
  id: string;
  name: string;
  email: string;
  image?: string | null;
  role: string;
  roles: string[];
};

export default function ComposeMessageScreen() {
  const [search, setSearch] = useState("");
  const [selectedRecipients, setSelectedRecipients] = useState<Recipient[]>([]);
  const [recipientError, setRecipientError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [bodySelection, setBodySelection] = useState({ start: 0, end: 0 });
  const normalizedSearch = search.trim();
  const canSearch = normalizedSearch.length >= 2;
  const recipients = useMessageRecipientsQuery(normalizedSearch, canSearch);
  const mutation = useScopedMutation(sendMessage);
  const { colors } = useTheme();
  const form = useMessageFieldsForm(async (fields) => {
    if (!selectedRecipients.length) {
      setRecipientError("Choose at least one recipient.");
      return;
    }
    setRecipientError("");
    setSubmitError("");
    try {
      await mutation.mutateAsync({
        request: {
          ...fields,
          bodyHtml: markdownMessageToHtml(fields.body),
          recipientIds: selectedRecipients.map((person) => person.id),
        },
      });
      router.back();
    } catch {
      setSubmitError("We couldn't send that message. Please try again.");
    }
  });

  function toggleRecipient(person: Recipient) {
    setSelectedRecipients((selected) => {
      if (selected.some((item) => item.id === person.id)) {
        return selected.filter((item) => item.id !== person.id);
      }
      if (selected.length >= 25) return selected;
      return [...selected, person];
    });
    setRecipientError("");
  }

  function removeRecipient(id: string) {
    setSelectedRecipients((selected) =>
      selected.filter((person) => person.id !== id),
    );
  }

  return (
    <Screen
      title="New message"
      subtitle="Write to people in your school"
      left={<HeaderBackButton />}
      refreshing={recipients.isRefetching}
      onRefresh={() => {
        if (canSearch) void recipients.refetch();
      }}
    >
      <View style={styles.content}>
        <Card padding={spacing.lg} style={styles.introCard}>
          <View style={styles.introIcon}>
            <Send size={20} color={colors.primary} />
          </View>
          <View style={styles.introText}>
            <Text style={[type.bodyStrong, { color: colors.foreground }]}>
              Start a conversation
            </Text>
            <Text style={[type.caption, { color: colors.mutedForeground }]}>
              Choose up to 25 recipients, add a subject and write your message.
            </Text>
          </View>
        </Card>

        <View style={styles.section}>
          <View style={styles.sectionHeading}>
            <View style={styles.sectionTitleWrap}>
              <Text style={[type.bodyStrong, { color: colors.foreground }]}>
                Recipients
              </Text>
              <Text style={[type.caption, { color: colors.mutedForeground }]}>
                Search by name or email
              </Text>
            </View>
            <View style={[styles.countBadge, { backgroundColor: colors.accent }]}>
              <Text style={[type.caption, { color: colors.accentForeground, fontFamily: fonts.semibold }]}>
                {selectedRecipients.length}/25
              </Text>
            </View>
          </View>

          <TextField
            label="Search people"
            value={search}
            onChangeText={setSearch}
            placeholder="Type at least 2 characters…"
            icon={<Search size={18} color={colors.mutedForeground} />}
            returnKeyType="search"
            autoCapitalize="none"
          />

          {selectedRecipients.length > 0 ? (
            <View style={styles.selectedPanel}>
              <View style={styles.selectedHeader}>
                <Text style={[type.caption, { color: colors.mutedForeground }]}>
                  SELECTED PEOPLE
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Clear selected recipients"
                  onPress={() => setSelectedRecipients([])}
                  hitSlop={8}
                >
                  <Text style={[type.caption, { color: colors.primary, fontFamily: fonts.semibold }]}>
                    Clear all
                  </Text>
                </Pressable>
              </View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.selectedList}
                keyboardShouldPersistTaps="handled"
              >
                {selectedRecipients.map((person) => (
                  <View
                    key={person.id}
                    style={[
                      styles.selectedChip,
                      {
                        backgroundColor: colors.card,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <Avatar name={person.name} uri={person.image} size={30} />
                    <Text
                      numberOfLines={1}
                      style={[type.caption, styles.selectedName, { color: colors.foreground }]}
                    >
                      {person.name}
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${person.name}`}
                      onPress={() => removeRecipient(person.id)}
                      hitSlop={8}
                      style={styles.removeButton}
                    >
                      <X size={14} color={colors.mutedForeground} />
                    </Pressable>
                  </View>
                ))}
              </ScrollView>
            </View>
          ) : null}

          {recipientError ? (
            <Text accessibilityRole="alert" style={[type.caption, { color: colors.destructive }]}>
              {recipientError}
            </Text>
          ) : null}

          {!canSearch ? (
            <View style={[styles.searchPrompt, { borderColor: colors.border, backgroundColor: colors.card }]}>
              <View style={[styles.promptIcon, { backgroundColor: colors.accent }]}>
                <Users size={20} color={colors.primary} />
              </View>
              <Text style={[type.bodyStrong, { color: colors.foreground, textAlign: "center" }]}>
                Find your recipients
              </Text>
              <Text style={[type.caption, { color: colors.mutedForeground, textAlign: "center" }]}>
                Enter at least 2 characters to search your school directory. People are loaded as you search.
              </Text>
            </View>
          ) : recipients.isPending ? (
            <Card>
              <SkeletonRow />
              <SkeletonRow />
              <SkeletonRow />
            </Card>
          ) : recipients.isError ? (
            <ErrorState
              title="Unable to load recipients"
              message="Check your connection and try the search again."
              actionLabel="Retry"
              onAction={() => void recipients.refetch()}
            />
          ) : recipients.data.length === 0 ? (
            <EmptyState
              title="No people found"
              message="Try another name or email address."
              icon={<Search size={30} color={colors.mutedForeground} />}
              hue="sky"
            />
          ) : (
            <Card padding={spacing.sm} style={styles.peopleCard}>
              <View style={styles.resultsHeading}>
                <Text style={[type.caption, { color: colors.mutedForeground }]}>
                  {recipients.data.length} {recipients.data.length === 1 ? "person" : "people"} found
                </Text>
              </View>
              {recipients.data.map((person, index) => {
                const selected = selectedRecipients.some((item) => item.id === person.id);
                const disabled = !selected && selectedRecipients.length >= 25;
                return (
                  <Pressable
                    key={person.id}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: selected, disabled }}
                    accessibilityLabel={`${person.name}, ${person.role}`}
                    disabled={disabled}
                    onPress={() => toggleRecipient(person)}
                    style={({ pressed }) => [
                      styles.personRow,
                      {
                        backgroundColor: selected
                          ? colors.accent
                          : pressed
                            ? colors.muted
                            : "transparent",
                        opacity: disabled ? 0.45 : 1,
                      },
                      index < recipients.data.length - 1 && {
                        borderBottomWidth: StyleSheet.hairlineWidth,
                        borderBottomColor: colors.border,
                      },
                    ]}
                  >
                    <Avatar name={person.name} uri={person.image} size={44} />
                    <View style={styles.personDetails}>
                      <Text
                        numberOfLines={1}
                        style={[type.bodyStrong, { color: colors.foreground }]}
                      >
                        {person.name}
                      </Text>
                      <Text
                        numberOfLines={1}
                        style={[type.caption, { color: colors.mutedForeground }]}
                      >
                        {person.role} · {person.email}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.checkCircle,
                        {
                          backgroundColor: selected ? colors.primary : "transparent",
                          borderColor: selected ? colors.primary : colors.input,
                        },
                      ]}
                    >
                      {selected ? <Check size={15} color="#FFFFFF" strokeWidth={3} /> : null}
                    </View>
                  </Pressable>
                );
              })}
            </Card>
          )}
        </View>

        <View style={styles.section}>
          <View style={styles.sectionHeading}>
            <View style={styles.sectionTitleWrap}>
              <Text style={[type.bodyStrong, { color: colors.foreground }]}>
                Your message
              </Text>
              <Text style={[type.caption, { color: colors.mutedForeground }]}>
                Add a clear subject and message body
              </Text>
            </View>
          </View>
          <Card padding={spacing.lg}>
            <View style={styles.formFields}>
              <form.Field name="subject">
                {(field) => (
                  <FormField
                    field={field}
                    label="Subject"
                    placeholder="e.g. Important school update"
                    maxLength={160}
                    returnKeyType="next"
                  />
                )}
              </form.Field>
              <form.Field name="body">
                {(field) => (
                  <View style={[styles.richComposer, { borderColor: colors.border, backgroundColor: colors.card }]}>
                    <View style={styles.editorHeading}>
                      <Text style={[type.caption, { color: colors.foreground, fontFamily: fonts.semibold }]}>Message</Text>
                      <Text style={[type.caption, { color: colors.mutedForeground }]}>{field.state.value.length.toLocaleString()} / 10,000</Text>
                    </View>
                    <View style={[styles.formatToolbar, { borderColor: colors.border, backgroundColor: colors.surface ?? colors.card }]}>
                      {([
                        { label: "Bold", icon: <Bold size={18} color={colors.foreground} />, before: "**", after: "**" },
                        { label: "Italic", icon: <Italic size={18} color={colors.foreground} />, before: "*", after: "*" },
                        { label: "Underline", icon: <Underline size={18} color={colors.foreground} />, before: "<u>", after: "</u>" },
                        { label: "Strikethrough", icon: <Strikethrough size={18} color={colors.foreground} />, before: "~~", after: "~~" },
                        { label: "Bulleted list", icon: <List size={18} color={colors.foreground} />, before: "\\n- ", after: "" },
                        { label: "Numbered list", icon: <ListOrdered size={18} color={colors.foreground} />, before: "\\n1. ", after: "" },
                      ]).map((action) => (
                        <Pressable key={action.label} accessibilityRole="button" accessibilityLabel={action.label}
                          onPress={() => {
                            const value = field.state.value;
                            const start = Math.min(bodySelection.start, bodySelection.end);
                            const end = Math.max(bodySelection.start, bodySelection.end);
                            const selected = value.slice(start, end);
                            const insertion = selected ? action.before + selected + action.after : action.before + action.after;
                            const next = value.slice(0, start) + insertion + value.slice(end);
                            field.handleChange(next.slice(0, 10_000));
                            const cursor = selected ? start + insertion.length : start + action.before.length;
                            setBodySelection({ start: cursor, end: cursor });
                          }}
                          style={({ pressed }) => [styles.formatButton, { backgroundColor: pressed ? colors.accent : "transparent" }]}>
                          {action.icon}
                        </Pressable>
                      ))}
                    </View>
                    <TextInput
                      accessibilityLabel="Message"
                      value={field.state.value}
                      onChangeText={field.handleChange}
                      onSelectionChange={(event) => setBodySelection(event.nativeEvent.selection)}
                      selection={bodySelection}
                      placeholder="Write your message here…"
                      placeholderTextColor={colors.mutedForeground}
                      multiline
                      textAlignVertical="top"
                      maxLength={10_000}
                      style={[styles.messageInput, { color: colors.foreground }]}
                    />
                    <Text style={[type.caption, { color: colors.mutedForeground, paddingHorizontal: spacing.md, paddingBottom: spacing.sm }]}>
                      Select text and use the toolbar to format it. You can also create bullet and numbered lists.
                    </Text>
                  </View>
                )}
              </form.Field>
            </View>
          </Card>
        </View>

        {submitError ? (
          <Text accessibilityRole="alert" style={[type.caption, { color: colors.destructive }]}>
            {submitError}
          </Text>
        ) : null}

        <form.Subscribe selector={(state) => state.isSubmitting}>
          {(isSubmitting) => (
            <Button
              label={`Send message${selectedRecipients.length ? ` · ${selectedRecipients.length}` : ""}`}
              onPress={() => void form.handleSubmit()}
              loading={isSubmitting || mutation.isPending}
              disabled={!selectedRecipients.length || !canSearch}
              icon={<Send size={17} color="#FFFFFF" />}
            />
          )}
        </form.Subscribe>
        <Button
          label="Cancel"
          variant="secondary"
          onPress={() => router.back()}
          disabled={mutation.isPending}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { gap: spacing.xl },
  introCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  introIcon: {
    width: 44,
    height: 44,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(99,102,241,0.12)",
  },
  introText: { flex: 1, gap: 3 },
  section: { gap: spacing.md },
  sectionHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  sectionTitleWrap: { flex: 1, gap: 2 },
  countBadge: {
    minWidth: 48,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: 999,
  },
  selectedPanel: { gap: spacing.sm },
  selectedHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  selectedList: { gap: spacing.sm, paddingVertical: spacing.xs },
  selectedChip: {
    maxWidth: 210,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    padding: spacing.xs,
    paddingRight: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.full,
  },
  selectedName: { maxWidth: 112 },
  removeButton: {
    width: 22,
    height: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  searchPrompt: {
    alignItems: "center",
    gap: spacing.sm,
    padding: spacing.xl,
    borderWidth: 1,
    borderRadius: radius.xl,
  },
  promptIcon: {
    width: 48,
    height: 48,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.xs,
  },
  peopleCard: { gap: spacing.xs },
  resultsHeading: {
    paddingHorizontal: spacing.sm,
    paddingTop: spacing.xs,
    paddingBottom: spacing.sm,
  },
  personRow: {
    minHeight: 68,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
  },
  personDetails: { flex: 1, minWidth: 0, gap: 3 },
  checkCircle: {
    width: 23,
    height: 23,
    borderWidth: 1.5,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  formFields: { gap: spacing.md },
  richComposer: { borderWidth: 1.5, borderRadius: radius.lg, overflow: "hidden" },
  editorHeading: { minHeight: 44, paddingHorizontal: spacing.md, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  formatToolbar: { flexDirection: "row", alignItems: "center", gap: spacing.xs, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth },
  formatButton: { width: 40, height: 40, borderRadius: radius.md, alignItems: "center", justifyContent: "center" },
  messageInput: { minHeight: 220, maxHeight: 360, paddingHorizontal: spacing.md, paddingTop: spacing.md, paddingBottom: spacing.md, fontSize: 16, lineHeight: 24 },
});
