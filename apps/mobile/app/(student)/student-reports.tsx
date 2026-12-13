import { useState } from "react";
import { ReportPreview } from "@/features/shared/ReportPreview";
import { Alert, View } from "react-native";
import { ClipboardList, Download } from "lucide-react-native";
import { Card } from "@/components/Surface";
import { EmptyState, ErrorState } from "@/components/States";
import { ListRow } from "@/components/ListRow";
import { Screen } from "@/components/Screen";
import { SkeletonRow } from "@/components/Skeleton";
import { Text } from "@/components/Typography";
import { downloadMyReport } from "@/api/student";
import {
  useMyAssessmentReportQuery,
  useMyPublishedReportsQuery,
} from "@/features/student/queries";
import { spacing, type, useTheme } from "@/theme/theme";

async function download(action: () => Promise<void>, title: string) {
  try {
    await action();
  } catch (error) {
    Alert.alert(
      `${title} download failed`,
      error instanceof Error
        ? error.message
        : "The PDF could not be downloaded.",
    );
  }
}

export default function StudentReportsScreen() {
  const assessment = useMyAssessmentReportQuery();
  const reports = useMyPublishedReportsQuery();
  const [selectedId, setSelectedId] = useState("");
  const selected = reports.data?.find((report) => report.id === selectedId);
  const { colors } = useTheme();
  const retry = () => {
    void Promise.all([assessment.refetch(), reports.refetch()]);
  };
  const hasPublishedReports = (reports.data?.length ?? 0) > 0;

  return (
    <Screen
      title="Reports"
      subtitle="Assessment progress and published results"
      refreshing={assessment.isRefetching || reports.isRefetching}
      onRefresh={retry}
    >
      <View style={{ gap: spacing.lg }}>
        <Card>
          <Text
            accessibilityRole="header"
            style={[
              type.headline,
              { color: colors.foreground, marginBottom: spacing.sm },
            ]}
          >
            Current assessment
          </Text>
          {assessment.isPending ? (
            <SkeletonRow />
          ) : assessment.isError ? (
            <ErrorState
              title="Assessment report unavailable"
              message="The current term report could not be loaded."
              actionLabel="Retry"
              onAction={() => void assessment.refetch()}
              hue="indigo"
            />
          ) : assessment.data?.scores.length ? (
            <>
              <Text
                style={[
                  type.caption,
                  { color: colors.mutedForeground, marginBottom: spacing.sm },
                ]}
              >
                {assessment.data.class.name} ·{" "}
                {assessment.data.academicYear.name}
              </Text>
              {assessment.data.scores.map((score, index, entries) => (
                <View key={score.id}>
                  <ListRow
                    title={score.subject.name}
                    subtitle={
                      score.percentage === null
                        ? "No score recorded"
                        : `${Math.round(score.percentage)}%${score.totalScore === null ? "" : ` · ${score.totalScore} marks`}`
                    }
                    status={
                      score.componentScores.length
                        ? `${score.componentScores.length} assessment${score.componentScores.length === 1 ? "" : "s"}`
                        : undefined
                    }
                    divider={index < entries.length - 1}
                  />
                  {score.learningAreas?.map((area) => (
                    <View
                      key={area.id}
                      style={{
                        marginStart: spacing.lg,
                        paddingVertical: spacing.xs,
                      }}
                    >
                      <Text
                        style={[
                          type.caption,
                          { color: colors.mutedForeground },
                        ]}
                      >
                        {area.name} · {area.weight}% of subject
                      </Text>
                      <Text
                        style={[type.bodyStrong, { color: colors.foreground }]}
                      >
                        {area.score.toFixed(1)} / 100
                      </Text>
                    </View>
                  ))}
                </View>
              ))}
            </>
          ) : (
            <EmptyState
              title="No assessment scores yet"
              message="Your current term assessment results will appear here."
              hue="indigo"
            />
          )}
        </Card>

        <Card>
          <Text
            accessibilityRole="header"
            style={[
              type.headline,
              { color: colors.foreground, marginBottom: spacing.sm },
            ]}
          >
            Published academic reports
          </Text>
          {reports.isPending ? (
            <>
              <SkeletonRow />
              <SkeletonRow />
            </>
          ) : reports.isError ? (
            <ErrorState
              title="Published reports unavailable"
              message="The report list could not be loaded."
              actionLabel="Retry"
              onAction={() => void reports.refetch()}
              hue="indigo"
            />
          ) : reports.data?.length ? (
            reports.data.map((report, index, entries) => (
              <ListRow
                key={report.id}
                title={report.set.name}
                subtitle={`${report.set.academicYear.name} · ${report.set.term.name} · ${new Date(report.publishedAt).toLocaleDateString()}`}
                leading={<ClipboardList size={20} color={colors.primary} />}
                trailing={
                  report.pdfAvailable ? (
                    <Download size={18} color={colors.primary} />
                  ) : undefined
                }
                status={report.pdfAvailable ? "PDF" : "Published"}
                divider={index < entries.length - 1}
                onPress={() => setSelectedId(report.id)}
                hue="indigo"
              />
            ))
          ) : (
            <Text style={[type.body, { color: colors.mutedForeground }]}>
              No published academic reports yet.
            </Text>
          )}
        </Card>

        {selected ? (
          <ReportPreview
            printable={!selected.pdfAvailable}
            title={selected.set.name}
            data={selected.data}
            approval={selected.approval}
            onShare={
              selected.pdfAvailable
                ? () =>
                    void download(
                      () =>
                        downloadMyReport({ params: { reportId: selected.id } }),
                      "Report",
                    )
                : undefined
            }
          />
        ) : null}
        {!hasPublishedReports && !reports.isPending ? (
          <Text style={[type.caption, { color: colors.mutedForeground }]}>
            Only results published for student viewing are listed. Downloads are
            shared securely from this device.
          </Text>
        ) : null}
      </View>
    </Screen>
  );
}
