import { toast } from "react-toastify";

export async function copyToClipboard(
  text: string,
  successMessage = "Copied to clipboard",
): Promise<void> {
  await navigator.clipboard.writeText(text);
  toast.success(successMessage);
}