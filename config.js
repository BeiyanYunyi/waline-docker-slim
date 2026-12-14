import privacy from '@waline-plugins/privacy';
import walinePluginClassItUp from 'waline-plugin-class-it-up';

const config = {
  plugins: [walinePluginClassItUp(), privacy],
};

export default config;
