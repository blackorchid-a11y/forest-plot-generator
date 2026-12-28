# Groups followed over time: tests at each time, changes from baseline, areas under the curve.
library(jsonlite)
set.seed(21)
R <- function(...) list(...)
# Subjects in rows and times in columns; every value differs, so rank tests are exact.
course <- function(n, shift, sd = 5, rho = 0.7) round(t(sapply(rnorm(n, 60, sd), function(b) b + as.numeric(arima.sim(list(ar = rho), length(shift), n.start = 40)) * 2.5 + shift)), 3)
two <- R(times = c(0, 4, 12, 24), arms = R(course(12, c(0, 0, -1, -1)), course(11, c(0, -3, -6, -7))))
three <- R(times = c(0, 1, 2, 6, 12), arms = R(course(9, rep(0, 5)), course(10, c(0, 1, 3, 4, 4)), course(8, c(0, 2, 5, 8, 9), sd = 8)))
three$arms[[1]][2, 4] <- NA; three$arms[[1]][5, 5] <- NA; three$arms[[2]][3, 3:5] <- NA; three$arms[[3]][7, 1] <- NA; three$arms[[3]][2, 2] <- NA
conc <- R(times = c(0.5, 1, 2, 4, 8, 24), arms = lapply(c(1, 1.5), function(f) round(t(sapply(exp(rnorm(10, 0, 0.3)), function(b) f * b * c(18, 40, 55, 41, 20, 3) * exp(rnorm(6, 0, 0.15)))), 3)))

test <- function(t, ratio = FALSE) { f <- if (ratio) exp else identity
  d <- if (length(t$estimate) == 2) t$estimate[[1]] - t$estimate[[2]] else t$estimate[[1]]
  R(statistic = t$statistic[[1]], df = if (is.null(t$parameter)) NULL else t$parameter[[1]], raw = t$p.value, difference = f(d), low = f(t$conf.int[1]), high = f(t$conf.int[2])) }
omnibus <- function(t) R(statistic = t$statistic[[1]], df1 = t$parameter[[1]], df2 = if (length(t$parameter) > 1) t$parameter[[2]] else NULL, raw = t$p.value)
adjusted <- function(l, how = "holm") { p <- p.adjust(sapply(l, `[[`, "raw"), how); Map(function(x, v) c(x, list(p = v)), l, p) }
each <- function(k, f, ...) adjusted(lapply(k, f), ...)
ok <- function(v) v[!is.na(v)]
welch <- function(a, b, ...) test(t.test(ok(b), ok(a), ...))
ranks <- function(a, b) test(wilcox.test(ok(b), ok(a), conf.int = TRUE, exact = TRUE, digits.rank = 10, tol.root = 1e-12))
change <- function(m, percent = FALSE) if (percent) (m - m[, 1]) / m[, 1] * 100 else m - m[, 1]
A <- two$arms[[1]]; B <- two$arms[[2]]
atTimes <- function(f, a = A, b = B, k = 2:4, ...) each(k, function(t) f(a[, t], b[, t]), ...)
within <- function(m, f) each(2:4, function(t) test(f(m[, t], m[, 1])))
pt <- function(x, y) t.test(x, y, paired = TRUE)
pw <- function(x, y) wilcox.test(round(x - y, 9), conf.int = TRUE, exact = TRUE, tol.root = 1e-12)

long <- function(arms) do.call(rbind, lapply(seq_along(arms), function(g) data.frame(g = g, id = paste(g, row(arms[[g]])), t = as.vector(col(arms[[g]])), y = as.vector(arms[[g]]))))
# Type III tests of group and of group by time, with the Greenhouse-Geisser correction.
mixed <- function(arms) {
  arms <- lapply(arms, function(m) m[complete.cases(m), , drop = FALSE]); y <- do.call(rbind, arms); g <- factor(rep(seq_along(arms), sapply(arms, nrow))); k <- ncol(y)
  between <- anova(lm(rowMeans(y) ~ g)); fit <- lm(y ~ g); inter <- anova(fit, lm(y ~ 1), X = ~1, test = "Spherical")
  contrasts(g) <- contr.sum(nlevels(g)); time <- anova(lm(y ~ g), lm(y ~ 0 + model.matrix(~g)[, -1]), X = ~1, test = "Spherical")
  R(n = nrow(y), group = R(f = between[1, "F value"], p = between[1, "Pr(>F)"]), time = R(f = time[2, "F"], p = time[2, "G-G Pr"]), interaction = R(f = inter[2, "F"], p = inter[2, "G-G Pr"]))
}
area <- function(m, x) apply(m, 1, function(y) if (is.na(y[1]) || is.na(y[length(y)])) NA else { k <- !is.na(y); sum(diff(x[k]) * (head(y[k], -1) + tail(y[k], -1)) / 2) })
own <- function(m, x) area(m, x) - m[, 1] * diff(range(x))
a3 <- three$arms; column <- function(t) data.frame(y = unlist(lapply(a3, function(m) m[, t])), g = factor(rep(1:3, sapply(a3, nrow))))
lA <- log(conc$arms[[1]]); lB <- log(conc$arms[[2]])
logged <- function(k) each(k, function(t) test(t.test(lB[, t], lA[, t]), TRUE))

out <- R(
  two = R(times = two$times, arms = two$arms, welch = atTimes(welch), student = atTimes(function(a, b) welch(a, b, var.equal = TRUE)), rank = atTimes(ranks), withBaseline = atTimes(welch, k = 1:4, how = "bonferroni"),
    difference = atTimes(welch, change(A), change(B)), percent = atTimes(welch, change(A, TRUE), change(B, TRUE)),
    within = lapply(two$arms, within, pt), withinRank = lapply(two$arms, within, pw), mixed = mixed(two$arms), mixedChange = mixed(lapply(two$arms, function(m) change(m)[, -1])),
    total = welch(area(A, two$times), area(B, two$times)), incremental = welch(own(A, two$times), own(B, two$times)), areas = lapply(two$arms, area, two$times)),
  three = R(times = three$times, arms = a3,
    anova = each(2:5, function(t) omnibus(oneway.test(y ~ g, column(t), var.equal = TRUE))), welchAnova = each(2:5, function(t) omnibus(oneway.test(y ~ g, column(t)))),
    kruskal = each(2:5, function(t) omnibus(kruskal.test(y ~ g, column(t)))),
    control = adjusted(unlist(lapply(2:5, function(t) lapply(2:3, function(g) welch(a3[[1]][, t], a3[[g]][, t]))), recursive = FALSE)),
    mixed = mixed(a3), areas = lapply(a3, area, three$times),
    total = omnibus(oneway.test(y ~ g, data.frame(y = unlist(lapply(a3, area, three$times)), g = factor(rep(1:3, sapply(a3, nrow)))), var.equal = TRUE))),
  conc = R(times = conc$times, arms = conc$arms, ratio = logged(2:6),
    total = test(t.test(log(area(conc$arms[[2]], conc$times)), log(area(conc$arms[[1]], conc$times))), TRUE)))
write_json(out, "test/reference/timecourse.json", digits = NA, auto_unbox = TRUE, na = "null")
