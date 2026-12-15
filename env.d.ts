/// <reference types="vite/client" />

declare module "*.vue" {
  import { DefineComponent } from "vue";
  const component: DefineComponent<object, object, unknown>;
  export default component;
}

interface ImportMetaEnv {
  readonly BASE_URL: string;
  readonly VITE_CONTACT_API_BASE_URL?: string;
  readonly VITE_RADIO_STREAM_URL?: string;
  readonly VITE_RADIO_JSON_URL?: string;
  readonly VITE_RADIO_ARTWORK_URL?: string;
  // Add other env variables as needed
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

// Add missing DOM types for newer web APIs
declare global {
  interface ToggleEventInit extends EventInit {
    newState?: string;
    oldState?: string;
  }

  interface ToggleEvent extends Event {
    readonly newState: string;
    readonly oldState: string;
  }

  var ToggleEvent: {
    prototype: ToggleEvent;
    new (type: string, eventInitDict?: ToggleEventInit): ToggleEvent;
  };
}

export {};
