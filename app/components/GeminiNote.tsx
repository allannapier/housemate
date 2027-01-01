import Icon from "./Icon";

export default function GeminiNote({ children = "Photo reading and answers by Gemini" }: { children?: React.ReactNode }) {
  return (
    <p className="gemini">
      <Icon name="spark" size={16} />
      {children}
    </p>
  );
}
