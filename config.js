import privacy from '@waline-plugins/privacy';
import walinePluginClassItUp from 'waline-plugin-class-it-up';
import pluginPow from 'waline-plugin-pow';

const config = {
  plugins: [pluginPow(), walinePluginClassItUp(), privacy],
};

export default config;
