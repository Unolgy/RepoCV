import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ErrorBoundary } from "../components/common/ErrorBoundary";

const BrokenChild: React.FC = () => {
  throw new Error("boom in test");
};

describe("ErrorBoundary", () => {
  it("renders fallback UI when a child throws", () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      render(
        <ErrorBoundary fallbackTitle="测试模块">
          <BrokenChild />
        </ErrorBoundary>
      );
      expect(screen.getByText(/测试模块/)).toBeInTheDocument();
      expect(screen.getByText(/boom in test/)).toBeInTheDocument();
    } finally {
      errSpy.mockRestore();
    }
  });
});
