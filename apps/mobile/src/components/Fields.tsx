import { Search } from "lucide-react-native";
import { useTheme } from "@/theme/theme";
import { TextField } from "./TextField";
export function SearchBar({
  label = "Search",
  value,
  onChange,
  disabled = false,
}: {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <TextField
      label={label}
      value={value}
      onChangeText={onChange}
      editable={!disabled}
      returnKeyType="search"
      icon={<Search size={20} color={colors.mutedForeground} />}
      accessibilityState={{ disabled }}
    />
  );
}
export function OtpInput({
  value,
  onChange,
  error,
  disabled = false,
}: {
  value: string;
  onChange: (value: string) => void;
  error?: string;
  disabled?: boolean;
}) {
  return (
    <TextField
      label="Six-digit verification code"
      value={value}
      onChangeText={(v) => onChange(v.replace(/\D/g, "").slice(0, 6))}
      editable={!disabled}
      keyboardType="number-pad"
      textContentType="oneTimeCode"
      autoComplete="one-time-code"
      maxLength={6}
      error={error}
      accessibilityState={{ disabled }}
    />
  );
}
