import React from "react";
import SwaggerPreview from "../components/viewer/SwaggerPreview.jsx";

/**
 * InteractiveViewerPage: Dedicated interactive OpenAPI reference page.
 */
export default function InteractiveViewerPage({ spec, onGenerateSpec, theme = "dark" }) {
  return (
    <div>
      <div className="sc-page-header">
        <div>
          <h1 className="sc-page-title">Interactive API Documentation Viewer</h1>
          <p className="sc-page-subtitle">
            Explore extracted routes, test operations, and inspect schemas via Scalar or Swagger UI.
          </p>
        </div>
      </div>
      <SwaggerPreview spec={spec} onGenerateSpec={onGenerateSpec} height="850px" theme={theme} showSidebar={true} />
    </div>
  );
}
