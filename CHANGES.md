# Changelog

## 0.1.0-beta - Experimental

- Add an experimental Ulanzi Studio bridge implementing its WebSocket protocol to connect Ulanzi events and display updates to PilotsDeck.
- Keep PilotsDeck's existing simulator integrations, actions, and rendering engine unchanged.
- Add the Ulanzi plugin manifest, JSON-based settings inspector, and Windows packaging script.
- Add two Windows installation options: an integrated Ulanzi-only PilotsDeck installer and a standalone ZIP/CMD installer.
- Add a one-command integrated installer build that bootstraps CFIT packages from source; credit JKWTCN's PilotsDock and CFIT projects for informing the workflow.
- Add guided property-inspector forms for common actions while keeping the advanced JSON editor.
- Document the build, installation, and removal steps for both installer options.

This is an unofficial beta fork. Windows builds and physical-device behavior have not yet been verified.