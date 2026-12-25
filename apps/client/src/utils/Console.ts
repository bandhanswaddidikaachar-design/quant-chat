import pkg from '../../package.json'

/** 控制台打印版本信息 */
export const consolePrint = () => {
  console.log(
    `%c 🍀 ${pkg.name} ${pkg.version}`,
    'font-size:20px;border-left: 4px solid #0f766e;background: #cef9ec;font-family: Comic Sans MS, cursive;color:#581845;padding:10px;border-radius:4px;',
    `${pkg.author.url}`
  )
}
