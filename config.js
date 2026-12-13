import privacy from '@waline-plugins/privacy';
import walinePluginClassItUp from 'waline-plugin-class-it-up';
import pluginPow from 'waline-plugin-pow';
import pluginUid from 'waline-plugin-uid';

const config = {
  plugins: [pluginPow(), walinePluginClassItUp(), privacy, pluginUid],
};

export default config;
